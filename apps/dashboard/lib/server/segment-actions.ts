"use server";

import { revalidatePath } from "next/cache";
import { createSegment, deleteSegment, DomainError, updateSegment } from "@launchsoftly/core";
import type { TargetingRule } from "@launchsoftly/types";
import { getServices } from "./services.js";
import { requireSession } from "./session.js";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

function toError(e: unknown): ActionResult {
  if (e instanceof DomainError) return { ok: false, error: e.message };
  return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
}

export async function createSegmentAction(input: {
  key: string;
  name: string;
  description?: string;
}): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    await createSegment(deps, principal, { projectId, ...input });
    revalidatePath("/segments");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function updateSegmentAction(input: {
  key: string;
  name?: string;
  description?: string;
  included?: string[];
  excluded?: string[];
  rules?: TargetingRule[];
}): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    await updateSegment(deps, principal, { projectId, ...input });
    revalidatePath(`/segments/${input.key}`);
    revalidatePath("/segments");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function deleteSegmentAction(key: string): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    await deleteSegment(deps, principal, projectId, key);
    revalidatePath("/segments");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
