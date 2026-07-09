import { createHash } from "node:crypto";
import type { SdkKeyRepository } from "@launchsoftly/core";

/** SDK keys are stored as sha256 hashes; the plaintext is shown once at issue. */
export function hashSdkKey(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

export interface AuthedKey {
  orgId: string;
  projectId: string;
  envId: string;
  type: "server" | "client";
}

/** Resolves a plaintext SDK key to its env scope, or null if unknown. */
export async function authenticate(
  sdkKeys: SdkKeyRepository,
  plaintext: string | undefined,
): Promise<AuthedKey | null> {
  if (!plaintext) return null;
  const record = await sdkKeys.getByHash(hashSdkKey(plaintext));
  if (!record) return null;
  return { orgId: record.orgId, projectId: record.projectId, envId: record.envId, type: record.type };
}

/** Extracts the key from `Authorization: Bearer <key>` or `?sdkKey=`. */
export function extractKey(
  authHeader: string | undefined,
  queryKey: string | undefined,
): string | undefined {
  if (authHeader?.startsWith("Bearer ")) return authHeader.slice("Bearer ".length).trim();
  return queryKey;
}
