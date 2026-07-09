"use server";

import { revalidatePath } from "next/cache";
import {
  createSdkKey,
  DomainError,
  revokeSdkKey,
  type SdkKeyView,
} from "@launchsoftly/core";
import type { SdkKeyType } from "@launchsoftly/types";
import { getServices } from "./services.js";
import { requireSession } from "./session.js";

export interface CreateKeyResult {
  ok: boolean;
  error?: string;
  /** The plaintext is returned exactly once, to show the user. */
  plaintext?: string;
  view?: SdkKeyView;
}

function domainError(e: unknown): string {
  return e instanceof DomainError ? e.message : e instanceof Error ? e.message : "Unknown error";
}

export async function createSdkKeyAction(input: {
  envId: string;
  type: SdkKeyType;
  name: string;
}): Promise<CreateKeyResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    const created = await createSdkKey(deps, principal, input);
    revalidatePath("/keys");
    return { ok: true, plaintext: created.plaintext, view: created.view };
  } catch (e) {
    return { ok: false, error: domainError(e) };
  }
}

export async function revokeSdkKeyAction(keyHash: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await revokeSdkKey(deps, principal, keyHash);
    revalidatePath("/keys");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: domainError(e) };
  }
}
