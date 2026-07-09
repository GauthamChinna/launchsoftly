"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createEnvironment, DomainError, removeEnvironment, renameEnvironment } from "@launchsoftly/core";
import { getServices } from "./services.js";
import { requireSession } from "./session.js";
import { ENV_COOKIE } from "../current-env.js";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

function toError(e: unknown): ActionResult {
  if (e instanceof DomainError) return { ok: false, error: e.message };
  return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
}

export async function createEnvironmentAction(input: { key: string; name: string; requireApproval: boolean }): Promise<ActionResult> {
  try {
    const { principal, projectId } = await requireSession();
    const { deps } = getServices();
    await createEnvironment(deps, principal, { projectId, ...input });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function renameEnvironmentAction(input: { envId: string; name: string }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await renameEnvironment(deps, principal, input);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function removeEnvironmentAction(envId: string): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await removeEnvironment(deps, principal, { envId });
    (await cookies()).delete(ENV_COOKIE); // the active env may have been the removed one
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
