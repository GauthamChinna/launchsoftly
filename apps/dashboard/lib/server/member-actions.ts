"use server";

import { revalidatePath } from "next/cache";
import {
  changeMemberRole,
  DomainError,
  inviteMember,
  removeMember,
  revokeInvitation,
} from "@launchsoftly/core";
import type { Role } from "@launchsoftly/types";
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

export async function inviteMemberAction(input: { email: string; role: Role }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await inviteMember(deps, principal, input);
    revalidatePath("/team");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function revokeInviteAction(invitationId: string): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await revokeInvitation(deps, principal, invitationId);
    revalidatePath("/team");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function changeRoleAction(input: { userId: string; role: Role }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await changeMemberRole(deps, principal, input);
    revalidatePath("/team");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function removeMemberAction(userId: string): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await removeMember(deps, principal, userId);
    revalidatePath("/team");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
