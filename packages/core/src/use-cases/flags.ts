import type {
  EnvId,
  Flag,
  FlagConfig,
  FlagKey,
  FlagKind,
  IndividualTarget,
  Principal,
  ProjectId,
  TargetingRule,
  Variation,
  VariationOrRollout,
} from "@launchsoftly/types";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { alreadyExists, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export interface CreateFlagInput {
  projectId: ProjectId;
  key: FlagKey;
  kind: FlagKind;
  name: string;
  description?: string;
  variations: Variation[];
  tags?: string[];
  temporary?: boolean;
  /** Environments to seed an initial (off) config for. */
  envIds: EnvId[];
}

/**
 * Creates a flag definition and seeds a default-off config in each environment.
 * Boolean flags default to [false, true]; off serves index 0, fallthrough 1.
 */
export async function createFlag(
  deps: UseCaseDeps,
  principal: Principal,
  input: CreateFlagInput,
): Promise<Flag> {
  authorize(principal, principal.orgId, "flag.write");

  if (!KEY_RE.test(input.key)) {
    throw validation("Invalid flag key", { key: input.key, pattern: KEY_RE.source });
  }
  if (input.variations.length < 2) {
    throw validation("A flag needs at least two variations");
  }

  const project = await deps.projects.get(principal.orgId, input.projectId);
  if (!project) throw notFound("Project", input.projectId);

  const existing = await deps.flags.getFlag(principal.orgId, input.projectId, input.key);
  if (existing) throw alreadyExists("Flag", input.key);

  const now = deps.clock.now();
  const flag: Flag = {
    orgId: principal.orgId,
    projectId: input.projectId,
    key: input.key,
    kind: input.kind,
    name: input.name,
    ...(input.description !== undefined ? { description: input.description } : {}),
    variations: input.variations,
    tags: input.tags ?? [],
    temporary: input.temporary ?? true,
    createdAt: now,
    updatedAt: now,
  };
  await deps.flags.upsertFlag(flag);

  // Seed an off config per environment.
  for (const envId of input.envIds) {
    const config: FlagConfig = {
      orgId: principal.orgId,
      projectId: input.projectId,
      envId,
      flagKey: input.key,
      on: false,
      targets: [],
      rules: [],
      fallthrough: { variation: input.variations.length - 1 },
      offVariation: 0,
      version: 1,
      updatedAt: now,
    };
    await deps.flags.setConfig(config);
  }

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "flag.create",
    targetType: "flag",
    targetId: input.key,
    after: flag,
    at: now,
  });

  return flag;
}

/** Flips a flag on/off in a single environment. */
export async function toggleFlag(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId; flagKey: FlagKey; on: boolean },
): Promise<FlagConfig> {
  authorize(principal, principal.orgId, "flag.toggle");

  const current = await deps.flags.getConfig(principal.orgId, input.envId, input.flagKey);
  if (!current) throw notFound("FlagConfig", `${input.envId}/${input.flagKey}`);

  if (current.on === input.on) return current; // idempotent no-op

  const now = deps.clock.now();
  const next: FlagConfig = {
    ...current,
    on: input.on,
    version: current.version + 1,
    updatedAt: now,
  };
  await deps.flags.setConfig(next);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "flag.toggle",
    targetType: "flag",
    targetId: input.flagKey,
    before: { on: current.on },
    after: { on: next.on },
    at: now,
  });

  return next;
}

/** Replaces the targeting of a flag config in one environment. */
export async function setTargeting(
  deps: UseCaseDeps,
  principal: Principal,
  input: {
    envId: EnvId;
    flagKey: FlagKey;
    targets?: IndividualTarget[];
    rules?: TargetingRule[];
    fallthrough?: VariationOrRollout;
    offVariation?: number;
  },
): Promise<FlagConfig> {
  authorize(principal, principal.orgId, "flag.write");

  const current = await deps.flags.getConfig(principal.orgId, input.envId, input.flagKey);
  if (!current) throw notFound("FlagConfig", `${input.envId}/${input.flagKey}`);

  const now = deps.clock.now();
  const next: FlagConfig = {
    ...current,
    targets: input.targets ?? current.targets,
    rules: input.rules ?? current.rules,
    fallthrough: input.fallthrough ?? current.fallthrough,
    offVariation: input.offVariation ?? current.offVariation,
    version: current.version + 1,
    updatedAt: now,
  };
  await deps.flags.setConfig(next);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "flag.setTargeting",
    targetType: "flag",
    targetId: input.flagKey,
    before: {
      targets: current.targets,
      rules: current.rules,
      fallthrough: current.fallthrough,
    },
    after: { targets: next.targets, rules: next.rules, fallthrough: next.fallthrough },
    at: now,
  });

  return next;
}

export async function listFlags(
  deps: UseCaseDeps,
  principal: Principal,
  projectId: ProjectId,
): Promise<Flag[]> {
  authorize(principal, principal.orgId, "flag.read");
  return deps.flags.listFlags(principal.orgId, projectId);
}

/** Replaces a flag's tags (for organizing/searching flags). */
export async function setFlagTags(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; flagKey: FlagKey; tags: string[] },
): Promise<Flag> {
  authorize(principal, principal.orgId, "flag.write");
  const flag = await deps.flags.getFlag(principal.orgId, input.projectId, input.flagKey);
  if (!flag) throw notFound("Flag", input.flagKey);

  // Normalize: trimmed, lowercased, de-duped, non-empty.
  const tags = [...new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  const now = deps.clock.now();
  const next: Flag = { ...flag, tags, updatedAt: now };
  await deps.flags.upsertFlag(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "flag.setTags",
    targetType: "flag", targetId: input.flagKey, after: { tags }, at: now,
  });
  return next;
}

/** Archives a flag — a cleanup signal. Its config is untouched, so SDKs keep
 *  serving it and nothing breaks; it's hidden from the active list. */
export async function archiveFlag(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; flagKey: FlagKey },
): Promise<Flag> {
  authorize(principal, principal.orgId, "flag.write");
  const flag = await deps.flags.getFlag(principal.orgId, input.projectId, input.flagKey);
  if (!flag) throw notFound("Flag", input.flagKey);
  if (flag.archivedAt) return flag; // idempotent

  const now = deps.clock.now();
  const next: Flag = { ...flag, archivedAt: now, updatedAt: now };
  await deps.flags.upsertFlag(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "flag.archive",
    targetType: "flag", targetId: input.flagKey, at: now,
  });
  return next;
}

export async function unarchiveFlag(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; flagKey: FlagKey },
): Promise<Flag> {
  authorize(principal, principal.orgId, "flag.write");
  const flag = await deps.flags.getFlag(principal.orgId, input.projectId, input.flagKey);
  if (!flag) throw notFound("Flag", input.flagKey);

  const now = deps.clock.now();
  const next: Flag = { ...flag, updatedAt: now };
  delete next.archivedAt; // cleared; upsert writes via clean() which drops undefined
  await deps.flags.upsertFlag(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "flag.unarchive",
    targetType: "flag", targetId: input.flagKey, at: now,
  });
  return next;
}
