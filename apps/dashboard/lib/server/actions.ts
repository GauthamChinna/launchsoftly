"use server";

import { revalidatePath } from "next/cache";
import {
  archiveFlag,
  copyTargeting,
  createFlag,
  DomainError,
  proposeTargeting,
  proposeToggle,
  setFlagTags,
  unarchiveFlag,
  type CreateFlagInput,
} from "@launchsoftly/core";
import type { FlagKind, FlagValue, TargetingRule, VariationOrRollout } from "@launchsoftly/types";
import { getServices, listEnvironments } from "./services.js";
import { requireSession } from "./session.js";

export interface ActionResult {
  ok: boolean;
  error?: string;
  /** False when the change was queued as a pending approval instead of applied. */
  applied?: boolean;
}

function toError(e: unknown): ActionResult {
  if (e instanceof DomainError) return { ok: false, error: `${e.code}: ${e.message}` };
  return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
}

export async function toggleFlagAction(input: {
  envId: string;
  flagKey: string;
  on: boolean;
  scheduledFor?: string;
}): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    const res = await proposeToggle(deps, principal, input);
    revalidatePath("/flags");
    revalidatePath(`/flags/${input.flagKey}`);
    revalidatePath("/changes");
    return { ok: true, applied: res.applied };
  } catch (e) {
    return toError(e);
  }
}

export async function createFlagAction(input: {
  key: string;
  name: string;
  kind: FlagKind;
  description?: string;
  jsonValue?: unknown;
  tags?: string[];
}): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    const envs = await listEnvironments(principal.orgId, projectId);

    const variations =
      input.kind === "boolean"
        ? [{ value: false, name: "off" }, { value: true, name: "on" }]
        : input.kind === "json"
          ? [{ value: {} as FlagValue, name: "off" }, { value: (input.jsonValue ?? {}) as FlagValue, name: "on" }]
          : [{ value: "control", name: "control" }, { value: "treatment", name: "treatment" }];

    const payload: CreateFlagInput = {
      projectId,
      key: input.key.trim(),
      kind: input.kind,
      name: input.name.trim(),
      ...(input.description ? { description: input.description } : {}),
      variations,
      ...(input.tags && input.tags.length ? { tags: input.tags } : {}),
      temporary: true,
      envIds: envs.map((e) => e.id),
    };
    await createFlag(deps, principal, payload);
    revalidatePath("/flags");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function setFlagTagsAction(input: { flagKey: string; tags: string[] }): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    await setFlagTags(deps, principal, { projectId, flagKey: input.flagKey, tags: input.tags });
    revalidatePath("/flags");
    revalidatePath(`/flags/${input.flagKey}`);
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function copyTargetingAction(input: {
  flagKey: string;
  fromEnvId: string;
  toEnvId: string;
}): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    const res = await copyTargeting(deps, principal, input);
    revalidatePath(`/flags/${input.flagKey}`);
    revalidatePath("/changes");
    return { ok: true, applied: res.applied };
  } catch (e) {
    return toError(e);
  }
}

export async function archiveFlagAction(input: { flagKey: string; archive: boolean }): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    if (input.archive) await archiveFlag(deps, principal, { projectId, flagKey: input.flagKey });
    else await unarchiveFlag(deps, principal, { projectId, flagKey: input.flagKey });
    revalidatePath("/flags");
    revalidatePath(`/flags/${input.flagKey}`);
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function setTargetingAction(input: {
  envId: string;
  flagKey: string;
  rules: TargetingRule[];
  fallthrough: VariationOrRollout;
  offVariation: number;
  scheduledFor?: string;
}): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    const res = await proposeTargeting(deps, principal, input);
    revalidatePath(`/flags/${input.flagKey}`);
    revalidatePath("/flags");
    revalidatePath("/changes");
    return { ok: true, applied: res.applied };
  } catch (e) {
    return toError(e);
  }
}
