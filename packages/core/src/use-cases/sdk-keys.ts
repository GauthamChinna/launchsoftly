import type { Principal, SdkKeyType } from "@launchsoftly/types";
import type { SdkKeyRecord } from "../ports/index.js";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

/** A key record safe to send to the UI (never the server-key plaintext). */
export interface SdkKeyView {
  keyHash: string;
  envId: string;
  type: SdkKeyType;
  name: string;
  maskedKey: string;
  /** Present only for client (public) keys. */
  clientKey?: string;
  createdAt: string;
  lastUsedAt?: string;
}

function toView(r: SdkKeyRecord): SdkKeyView {
  return {
    keyHash: r.keyHash,
    envId: r.envId,
    type: r.type,
    name: r.name,
    maskedKey: r.maskedKey,
    ...(r.type === "client" && r.clientKey ? { clientKey: r.clientKey } : {}),
    createdAt: r.createdAt,
    ...(r.lastUsedAt ? { lastUsedAt: r.lastUsedAt } : {}),
  };
}

function mask(plaintext: string): string {
  // Show enough to identify (prefix) without revealing a secret key.
  const head = plaintext.slice(0, 12);
  const tail = plaintext.slice(-4);
  return `${head}…${tail}`;
}

export async function listSdkKeys(
  deps: UseCaseDeps,
  principal: Principal,
  envId: string,
): Promise<SdkKeyView[]> {
  authorize(principal, principal.orgId, "sdkkey.write");
  const keys = await deps.sdkKeys.listByEnv(principal.orgId, envId);
  return keys
    .map(toView)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export interface CreatedSdkKey {
  view: SdkKeyView;
  /** Full plaintext — shown to the user exactly once at creation. */
  plaintext: string;
}

/** Issues a new SDK key for an environment. The plaintext is returned once. */
export async function createSdkKey(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: string; type: SdkKeyType; name: string },
): Promise<CreatedSdkKey> {
  authorize(principal, principal.orgId, "sdkkey.write");
  const name = input.name.trim();
  if (!name) throw validation("A key name is required");

  const env = await deps.envs.get(principal.orgId, input.envId);
  if (!env) throw notFound("Environment", input.envId);

  // Prefix identifies kind + environment; entropy from two ids.
  const prefix = input.type === "client" ? "csdk" : "ssdk";
  const entropy = (deps.ids.newId() + deps.ids.newId()).replace(/-/g, "").slice(0, 32);
  const plaintext = `${prefix}-${env.key}-${entropy}`;
  const keyHash = deps.hasher.sha256(plaintext);
  const now = deps.clock.now();

  const record: SdkKeyRecord = {
    keyHash,
    orgId: principal.orgId,
    projectId: env.projectId,
    envId: input.envId,
    type: input.type,
    name,
    maskedKey: mask(plaintext),
    // Public client keys are retrievable later; secret server keys are not.
    ...(input.type === "client" ? { clientKey: plaintext } : {}),
    createdAt: now,
  };
  await deps.sdkKeys.create(record);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "sdkkey.create",
    targetType: "sdkKey",
    targetId: name,
    after: { type: input.type, envId: input.envId, masked: record.maskedKey },
    at: now,
  });

  return { view: toView(record), plaintext };
}

export async function revokeSdkKey(
  deps: UseCaseDeps,
  principal: Principal,
  keyHash: string,
): Promise<void> {
  authorize(principal, principal.orgId, "sdkkey.write");
  const key = await deps.sdkKeys.getByHash(keyHash);
  if (!key || key.orgId !== principal.orgId) throw notFound("SDK key", keyHash);

  await deps.sdkKeys.remove(keyHash);
  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "sdkkey.revoke",
    targetType: "sdkKey",
    targetId: key.name,
    before: { type: key.type, masked: key.maskedKey },
    at: deps.clock.now(),
  });
}
