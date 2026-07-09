import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flag, FlagConfig, Principal } from "@launchsoftly/types";
import type {
  AuditLog,
  Clock,
  Environment,
  EnvRepository,
  FlagRepository,
  IdGenerator,
  SdkKeyRecord,
  SdkKeyRepository,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import { createEnvironment, removeEnvironment, renameEnvironment } from "./environments.js";
import { DomainError } from "../domain/errors.js";

class FakeEnvs implements EnvRepository {
  e = new Map<string, Environment>();
  async get(o: string, id: string) { const x = this.e.get(id); return x && x.orgId === o ? x : null; }
  async listByProject(o: string, p: string) { return [...this.e.values()].filter((x) => x.orgId === o && x.projectId === p); }
  async create(x: Environment) { this.e.set(x.id, x); }
  async update(x: Environment) { this.e.set(x.id, x); }
  async remove(_o: string, id: string) { this.e.delete(id); }
}
class FakeFlags implements FlagRepository {
  flags: Flag[] = [];
  configs = new Map<string, FlagConfig>();
  async getFlag() { return null; }
  async listFlags(o: string, p: string) { return this.flags.filter((f) => f.orgId === o && f.projectId === p); }
  async upsertFlag() {}
  async removeFlag() {}
  async getConfig(o: string, e: string, k: string) { return this.configs.get(`${o}/${e}/${k}`) ?? null; }
  async setConfig(c: FlagConfig) { this.configs.set(`${c.orgId}/${c.envId}/${c.flagKey}`, c); }
  async removeConfig(o: string, e: string, k: string) { this.configs.delete(`${o}/${e}/${k}`); }
  async getEnvSnapshot() { return { envId: "", flags: {}, configs: {}, segments: {}, version: 0 }; }
}
class FakeKeys implements SdkKeyRepository {
  k = new Map<string, SdkKeyRecord>();
  async getByHash() { return null; }
  async listByEnv(o: string, e: string) { return [...this.k.values()].filter((x) => x.orgId === o && x.envId === e); }
  async create(r: SdkKeyRecord) { this.k.set(r.keyHash, r); }
  async remove(h: string) { this.k.delete(h); }
}

const clock: Clock = { now: () => "2026-07-02T00:00:00.000Z" };
const ids: IdGenerator = { newId: () => "id" };
const audit: AuditLog = { async append() {} };
const admin: Principal = { userId: "a", orgId: "o1", role: "admin" };
const writer: Principal = { userId: "w", orgId: "o1", role: "writer" };

function deps(envs: FakeEnvs, flags: FakeFlags, keys: FakeKeys): UseCaseDeps {
  return {
    envs, flags, sdkKeys: keys, clock, ids, audit,
    orgs: {} as never, projects: {} as never, segments: {} as never, members: {} as never,
    invitations: {} as never, changeRequests: {} as never, insights: {} as never, hasher: {} as never,
  };
}

function seedEnv(envs: FakeEnvs, key: string) {
  envs.e.set(`o1__p1__${key}`, { id: `o1__p1__${key}`, orgId: "o1", projectId: "o1__p1", key, name: key, createdAt: "", updatedAt: "" });
}

test("create environment seeds an off config for every existing flag", async () => {
  const envs = new FakeEnvs();
  const flags = new FakeFlags();
  flags.flags = [{ orgId: "o1", projectId: "o1__p1", key: "f", kind: "boolean", name: "F", variations: [{ value: false }, { value: true }], tags: [], temporary: false, createdAt: "", updatedAt: "" }];
  const d = deps(envs, flags, new FakeKeys());

  const env = await createEnvironment(d, admin, { projectId: "o1__p1", key: "qa", name: "QA" });
  assert.equal(env.id, "o1__p1__qa");
  const cfg = await flags.getConfig("o1", "o1__p1__qa", "f");
  assert.equal(cfg?.on, false);
});

test("writer cannot manage environments (RBAC)", async () => {
  await assert.rejects(
    () => createEnvironment(deps(new FakeEnvs(), new FakeFlags(), new FakeKeys()), writer, { projectId: "o1__p1", key: "x", name: "X" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("rename updates the environment name", async () => {
  const envs = new FakeEnvs();
  seedEnv(envs, "staging");
  const d = deps(envs, new FakeFlags(), new FakeKeys());
  const r = await renameEnvironment(d, admin, { envId: "o1__p1__staging", name: "Pre-prod" });
  assert.equal(r.name, "Pre-prod");
});

test("remove drops the env, its flag configs and keys", async () => {
  const envs = new FakeEnvs();
  seedEnv(envs, "production");
  seedEnv(envs, "staging");
  const flags = new FakeFlags();
  flags.flags = [{ orgId: "o1", projectId: "o1__p1", key: "f", kind: "boolean", name: "F", variations: [{ value: false }], tags: [], temporary: false, createdAt: "", updatedAt: "" }];
  flags.configs.set("o1/o1__p1__staging/f", { orgId: "o1", projectId: "o1__p1", envId: "o1__p1__staging", flagKey: "f", on: true, targets: [], rules: [], fallthrough: { variation: 0 }, offVariation: 0, version: 1, updatedAt: "" });
  const keys = new FakeKeys();
  keys.k.set("h", { keyHash: "h", orgId: "o1", projectId: "o1__p1", envId: "o1__p1__staging", type: "client", name: "k", maskedKey: "m", createdAt: "" });
  const d = deps(envs, flags, keys);

  await removeEnvironment(d, admin, { envId: "o1__p1__staging" });
  assert.equal(await envs.get("o1", "o1__p1__staging"), null);
  assert.equal(await flags.getConfig("o1", "o1__p1__staging", "f"), null);
  assert.equal(keys.k.size, 0);
});

test("cannot remove the last environment", async () => {
  const envs = new FakeEnvs();
  seedEnv(envs, "production");
  await assert.rejects(
    () => removeEnvironment(deps(envs, new FakeFlags(), new FakeKeys()), admin, { envId: "o1__p1__production" }),
    (e: unknown) => e instanceof DomainError && e.code === "CONFLICT",
  );
});
