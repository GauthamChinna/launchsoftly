import assert from "node:assert/strict";
import { test } from "node:test";
import type { Principal } from "@launchsoftly/types";
import type {
  Clock,
  Environment,
  EnvRepository,
  Hasher,
  IdGenerator,
  AuditLog,
  SdkKeyRecord,
  SdkKeyRepository,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import { createSdkKey, listSdkKeys, revokeSdkKey } from "./sdk-keys.js";
import { DomainError } from "../domain/errors.js";

class FakeKeys implements SdkKeyRepository {
  k = new Map<string, SdkKeyRecord>();
  async getByHash(h: string) { return this.k.get(h) ?? null; }
  async listByEnv(o: string, e: string) { return [...this.k.values()].filter((x) => x.orgId === o && x.envId === e); }
  async create(r: SdkKeyRecord) { this.k.set(r.keyHash, r); }
  async remove(h: string) { this.k.delete(h); }
}

const env: Environment = { id: "e1", orgId: "o1", projectId: "p1", key: "production", name: "Production", createdAt: "", updatedAt: "" };
const envs: EnvRepository = {
  async get(o, e) { return o === "o1" && e === "e1" ? env : null; },
  async listByProject() { return [env]; },
  async create() {},
  async update() {},
  async remove() {},
};
let n = 0;
const ids: IdGenerator = { newId: () => `id-${++n}-aaaa-bbbb` };
const clock: Clock = { now: () => "2026-07-01T00:00:00.000Z" };
const hasher: Hasher = { sha256: (s) => `h(${s})` };
const audit: AuditLog = { async append() {} };

function deps(keys: FakeKeys): UseCaseDeps {
  return {
    sdkKeys: keys, envs, ids, clock, hasher, audit,
    orgs: {} as never, projects: {} as never, flags: {} as never,
    segments: {} as never, members: {} as never, invitations: {} as never,
    changeRequests: {} as never, insights: {} as never,
  };
}

const admin: Principal = { userId: "u1", orgId: "o1", role: "admin" };
const writer: Principal = { userId: "u2", orgId: "o1", role: "writer" };

test("client key is created, masked, and retrievable", async () => {
  const keys = new FakeKeys();
  const d = deps(keys);
  const created = await createSdkKey(d, admin, { envId: "e1", type: "client", name: "web" });

  assert.match(created.plaintext, /^csdk-production-/);
  assert.equal(created.view.type, "client");
  assert.ok(created.view.maskedKey.includes("…"));
  // client key plaintext is retained for later retrieval
  assert.equal(created.view.clientKey, created.plaintext);

  const listed = await listSdkKeys(d, admin, "e1");
  assert.equal(listed.length, 1);
  assert.equal(listed[0]!.clientKey, created.plaintext);
});

test("server key plaintext is shown once and not retained", async () => {
  const keys = new FakeKeys();
  const d = deps(keys);
  const created = await createSdkKey(d, admin, { envId: "e1", type: "server", name: "backend" });

  assert.match(created.plaintext, /^ssdk-production-/);
  assert.equal(created.view.clientKey, undefined); // secret — never returned
  const stored = [...keys.k.values()][0]!;
  assert.equal(stored.clientKey, undefined); // secret — never stored in plaintext
  assert.equal(stored.keyHash, `h(${created.plaintext})`); // only the hash is kept
});

test("writer cannot manage keys (RBAC)", async () => {
  const keys = new FakeKeys();
  const d = deps(keys);
  await assert.rejects(
    () => createSdkKey(d, writer, { envId: "e1", type: "client", name: "x" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("revoke removes the key", async () => {
  const keys = new FakeKeys();
  const d = deps(keys);
  const created = await createSdkKey(d, admin, { envId: "e1", type: "client", name: "web" });
  await revokeSdkKey(d, admin, created.view.keyHash);
  assert.equal((await listSdkKeys(d, admin, "e1")).length, 0);
});
