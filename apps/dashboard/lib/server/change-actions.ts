"use server";

import { revalidatePath } from "next/cache";
import { cancelChangeRequest, DomainError, reviewChangeRequest, setEnvironmentApproval } from "@launchsoftly/core";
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

export async function reviewChangeAction(input: {
  id: string;
  decision: "approve" | "reject";
  note?: string;
}): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await reviewChangeRequest(deps, principal, input);
    revalidatePath("/changes");
    revalidatePath("/flags");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function cancelChangeAction(id: string): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await cancelChangeRequest(deps, principal, id);
    revalidatePath("/changes");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function setEnvApprovalAction(input: {
  envId: string;
  requireApproval: boolean;
}): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await setEnvironmentApproval(deps, principal, input);
    revalidatePath("/changes");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
