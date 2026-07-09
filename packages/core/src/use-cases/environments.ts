import type { EnvId, Principal, ProjectId } from "@launchsoftly/types";
import type { Environment } from "../ports/index.js";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { alreadyExists, conflict, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export async function listEnvironments(
  deps: UseCaseDeps,
  principal: Principal,
  projectId: ProjectId,
): Promise<Environment[]> {
  authorize(principal, principal.orgId, "project.read");
  return deps.envs.listByProject(principal.orgId, projectId);
}

/** Adds an environment to a project, seeding an "off" config for every flag. */
export async function createEnvironment(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; key: string; name: string; color?: string; requireApproval?: boolean },
): Promise<Environment> {
  authorize(principal, principal.orgId, "env.write");
  const key = input.key.trim();
  if (!KEY_RE.test(key)) throw validation("Invalid environment key", { key, pattern: KEY_RE.source });

  const existing = await deps.envs.listByProject(principal.orgId, input.projectId);
  if (existing.some((e) => e.key === key)) throw alreadyExists("Environment", key);

  const now = deps.clock.now();
  const envId = `${input.projectId}__${key}`;
  const env: Environment = {
    id: envId, orgId: principal.orgId, projectId: input.projectId, key, name: input.name.trim(),
    ...(input.color ? { color: input.color } : {}),
    requireApproval: input.requireApproval ?? false,
    createdAt: now, updatedAt: now,
  };
  await deps.envs.create(env);

  // Every existing flag needs a config in the new environment (off by default).
  const flags = await deps.flags.listFlags(principal.orgId, input.projectId);
  for (const flag of flags) {
    await deps.flags.setConfig({
      orgId: principal.orgId, projectId: input.projectId, envId, flagKey: flag.key,
      on: false, targets: [], rules: [],
      fallthrough: { variation: flag.variations.length - 1 }, offVariation: 0,
      version: 1, updatedAt: now,
    });
  }

  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "environment.create",
    targetType: "environment", targetId: key, after: { name: env.name }, at: now,
  });
  return env;
}

export async function renameEnvironment(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId; name: string; color?: string },
): Promise<Environment> {
  authorize(principal, principal.orgId, "env.write");
  const env = await deps.envs.get(principal.orgId, input.envId);
  if (!env) throw notFound("Environment", input.envId);

  const now = deps.clock.now();
  const next: Environment = { ...env, name: input.name.trim(), updatedAt: now };
  if (input.color) next.color = input.color;
  await deps.envs.update(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "environment.rename",
    targetType: "environment", targetId: env.key, before: { name: env.name }, after: { name: next.name }, at: now,
  });
  return next;
}

/** Removes an environment and its per-env flag configs + SDK keys. A project
 *  must keep at least one environment. */
export async function removeEnvironment(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId },
): Promise<void> {
  authorize(principal, principal.orgId, "env.write");
  const env = await deps.envs.get(principal.orgId, input.envId);
  if (!env) throw notFound("Environment", input.envId);

  const siblings = await deps.envs.listByProject(principal.orgId, env.projectId);
  if (siblings.length <= 1) throw conflict("A project must have at least one environment");

  // Cascade: drop this env's flag configs and SDK keys.
  const flags = await deps.flags.listFlags(principal.orgId, env.projectId);
  for (const flag of flags) {
    await deps.flags.removeConfig(principal.orgId, input.envId, flag.key);
  }
  const keys = await deps.sdkKeys.listByEnv(principal.orgId, input.envId);
  for (const key of keys) {
    await deps.sdkKeys.remove(key.keyHash);
  }
  await deps.envs.remove(principal.orgId, input.envId);

  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "environment.remove",
    targetType: "environment", targetId: env.key, before: { name: env.name }, at: deps.clock.now(),
  });
}
