import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flag, FlagConfig, Principal } from "@launchsoftly/types";
import type {
  AuditLog,
  ChangeRequest,
  ChangeRequestRepository,
  Clock,
  Environment,
  EnvRepository,
  FlagRepository,
  IdGenerator,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import {
  applyAllDueScheduledChanges,
  applyDueScheduledChanges,
  cancelChangeRequest,
  copyTargeting,
  listChangeRequests,
  proposeToggle,
  reviewChangeRequest,
  setEnvironmentApproval,
} from "./change-requests.js";
import { DomainError } from "../domain/errors.js";

const FUTURE = "2026-07-02T00:00:00.000Z"; // clock.now() is 2026-07-01
const PAST_DUE = "2026-07-03T00:00:00.000Z";

// --- fakes ----------------------------------------------------------------

function makeEnv(requireApproval: boolean): Environment {
  return { id: "prod", orgId: "o1", projectId: "p1", key: "production", name: "Production", requireApproval, createdAt: "", updatedAt: "" };
}

class FakeEnvs implements EnvRepository {
  env: Environment;
  constructor(env: Environment) { this.env = env; }
  async get(o: string, e: string) { return o === "o1" && e === "prod" ? this.env : null; }
  async listByProject() { return [this.env]; }
  async create() {}
  async update(env: Environment) { this.env = env; }
  async remove() {}
}

class FakeFlags implements FlagRepository {
  flag: Flag = { orgId: "o1", projectId: "p1", key: "f", kind: "boolean", name: "F", variations: [{ value: false }, { value: true }], tags: [], temporary: false, createdAt: "", updatedAt: "" };
  config: FlagConfig = { orgId: "o1", projectId: "p1", envId: "prod", flagKey: "f", on: false, targets: [], rules: [], fallthrough: { variation: 1 }, offVariation: 0, version: 1, updatedAt: "" };
  async getFlag() { return this.flag; }
  async listFlags() { return [this.flag]; }
  async upsertFlag() {}
  async removeFlag() {}
  async getConfig() { return this.config; }
  async setConfig(c: FlagConfig) { this.config = c; }
  async removeConfig() {}
  async getEnvSnapshot() { return { envId: "prod", flags: {}, configs: {}, segments: {}, version: 1 }; }
}

class FakeCRs implements ChangeRequestRepository {
  m = new Map<string, ChangeRequest>();
  async create(cr: ChangeRequest) { this.m.set(cr.id, cr); }
  async get(id: string) { return this.m.get(id) ?? null; }
  async listByOrg(o: string) { return [...this.m.values()].filter((c) => c.orgId === o); }
  async listDueByOrg(o: string, now: string) {
    return [...this.m.values()].filter((c) => c.orgId === o && c.status === "scheduled" && !!c.scheduledFor && c.scheduledFor <= now);
  }
  async listAllDue(now: string) {
    return [...this.m.values()].filter((c) => c.status === "scheduled" && !!c.scheduledFor && c.scheduledFor <= now);
  }
  async update(cr: ChangeRequest) { this.m.set(cr.id, cr); }
}

let n = 0;
const ids: IdGenerator = { newId: () => `cr-${++n}` };
const clock: Clock = { now: () => "2026-07-01T00:00:00.000Z" };
const audit: AuditLog = { async append() {} };

function makeDeps(envs: FakeEnvs, flags: FakeFlags, crs: FakeCRs): UseCaseDeps {
  return {
    envs, flags, changeRequests: crs, ids, clock, audit,
    orgs: {} as never, projects: {} as never, segments: {} as never,
    members: {} as never, invitations: {} as never, sdkKeys: {} as never, hasher: {} as never,
    insights: {} as never,
  };
}

const author: Principal = { userId: "writer1", orgId: "o1", role: "writer", email: "w@o1.com" };
const admin: Principal = { userId: "admin1", orgId: "o1", role: "admin", email: "a@o1.com" };
const reader: Principal = { userId: "r1", orgId: "o1", role: "reader" };

// --- tests ----------------------------------------------------------------

test("ungated environment applies the change immediately", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(new FakeEnvs(makeEnv(false)), flags, new FakeCRs());
  const res = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true });
  assert.equal(res.applied, true);
  assert.equal(flags.config.on, true); // applied
});

test("gated environment creates a pending request instead of applying", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);
  const res = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true, description: "ship it" });
  assert.equal(res.applied, false);
  assert.equal(flags.config.on, false); // NOT applied yet
  assert.equal(res.changeRequest?.status, "pending");
  assert.equal((await listChangeRequests(deps, admin)).length, 1);
});

test("a different reviewer can approve, which applies the change", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true });

  const reviewed = await reviewChangeRequest(deps, admin, { id: changeRequest!.id, decision: "approve" });
  assert.equal(reviewed.status, "applied");
  assert.equal(reviewed.reviewedBy, "admin1");
  assert.equal(flags.config.on, true); // now applied
});

test("author cannot review their own request (separation of duties)", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  // Make the author an admin so it's purely the self-review rule being tested.
  const adminAuthor: Principal = { userId: "admin1", orgId: "o1", role: "admin", email: "a@o1.com" };
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);
  const { changeRequest } = await proposeToggle(deps, adminAuthor, { envId: "prod", flagKey: "f", on: true });
  await assert.rejects(
    () => reviewChangeRequest(deps, adminAuthor, { id: changeRequest!.id, decision: "approve" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
  assert.equal(flags.config.on, false); // not applied
});

test("writer cannot review (RBAC)", async () => {
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), new FakeFlags(), crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true });
  await assert.rejects(
    () => reviewChangeRequest(deps, { userId: "writer2", orgId: "o1", role: "writer" }, { id: changeRequest!.id, decision: "approve" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("reject marks the request rejected without applying", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true });
  const reviewed = await reviewChangeRequest(deps, admin, { id: changeRequest!.id, decision: "reject", note: "not now" });
  assert.equal(reviewed.status, "rejected");
  assert.equal(flags.config.on, false);
});

test("cannot review an already-reviewed request", async () => {
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), new FakeFlags(), crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true });
  await reviewChangeRequest(deps, admin, { id: changeRequest!.id, decision: "approve" });
  await assert.rejects(
    () => reviewChangeRequest(deps, admin, { id: changeRequest!.id, decision: "reject" }),
    (e: unknown) => e instanceof DomainError && e.code === "CONFLICT",
  );
});

test("reader cannot propose changes (RBAC)", async () => {
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), new FakeFlags(), new FakeCRs());
  await assert.rejects(
    () => proposeToggle(deps, reader, { envId: "prod", flagKey: "f", on: true }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("scheduled change in an ungated env waits, then applies when due", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(false)), flags, crs);

  const res = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true, scheduledFor: FUTURE });
  assert.equal(res.applied, false);
  assert.equal(res.changeRequest?.status, "scheduled");
  assert.equal(flags.config.on, false); // not applied yet

  // Not due yet.
  assert.equal(await applyDueScheduledChanges(deps, "o1", "2026-07-01T12:00:00.000Z"), 0);
  assert.equal(flags.config.on, false);

  // Due → applied.
  const applied = await applyDueScheduledChanges(deps, "o1", PAST_DUE);
  assert.equal(applied, 1);
  assert.equal(flags.config.on, true);
  assert.equal((await crs.get(res.changeRequest!.id))?.status, "applied");
});

test("approving a scheduled request defers application until due", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);

  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true, scheduledFor: FUTURE });
  assert.equal(changeRequest?.status, "pending");

  const reviewed = await reviewChangeRequest(deps, admin, { id: changeRequest!.id, decision: "approve" });
  assert.equal(reviewed.status, "scheduled"); // approved but deferred
  assert.equal(flags.config.on, false);

  assert.equal(await applyDueScheduledChanges(deps, "o1", PAST_DUE), 1);
  assert.equal(flags.config.on, true);
});

test("global sweep applies due scheduled changes across orgs, ignoring not-yet-due", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(true)), flags, crs);

  // Two scheduled toggles (different orgs), one due and one in the future.
  crs.m.set("a", { id: "a", orgId: "o1", projectId: "p1", envId: "prod", flagKey: "f", change: { type: "toggle", on: true }, status: "scheduled", scheduledFor: FUTURE, requestedBy: "x", requestedAt: "" });
  crs.m.set("b", { id: "b", orgId: "o2", projectId: "p2", envId: "prod", flagKey: "f", change: { type: "toggle", on: true }, status: "scheduled", scheduledFor: FUTURE, requestedBy: "y", requestedAt: "" });

  // Before either is due.
  assert.equal(await applyAllDueScheduledChanges(deps, "2026-07-01T12:00:00.000Z"), 0);
  // After both are due.
  assert.equal(await applyAllDueScheduledChanges(deps, PAST_DUE), 2);
  assert.equal((await crs.get("a"))?.status, "applied");
  assert.equal((await crs.get("b"))?.status, "applied");
});

test("author can cancel their own scheduled request; it never applies", async () => {
  const flags = new FakeFlags();
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(false)), flags, crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true, scheduledFor: FUTURE });

  await cancelChangeRequest(deps, author, changeRequest!.id);
  assert.equal((await crs.get(changeRequest!.id))?.status, "rejected");
  assert.equal(await applyDueScheduledChanges(deps, "o1", PAST_DUE), 0);
  assert.equal(flags.config.on, false);
});

test("a non-author writer cannot cancel someone else's request", async () => {
  const crs = new FakeCRs();
  const deps = makeDeps(new FakeEnvs(makeEnv(false)), new FakeFlags(), crs);
  const { changeRequest } = await proposeToggle(deps, author, { envId: "prod", flagKey: "f", on: true, scheduledFor: FUTURE });
  await assert.rejects(
    () => cancelChangeRequest(deps, { userId: "writer2", orgId: "o1", role: "writer" }, changeRequest!.id),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("copyTargeting copies a source env's rules into the target env", async () => {
  // Flags keyed by env so source and target differ.
  const configs = new Map<string, FlagConfig>();
  const rule = { id: "r", clauses: [{ attribute: "attributes.country", op: "in" as const, values: ["IN"] }], serve: { variation: 1 } };
  configs.set("staging", { orgId: "o1", projectId: "p1", envId: "staging", flagKey: "f", on: true, targets: [], rules: [rule], fallthrough: { variation: 0 }, offVariation: 0, version: 1, updatedAt: "" });
  configs.set("prod", { orgId: "o1", projectId: "p1", envId: "prod", flagKey: "f", on: false, targets: [], rules: [], fallthrough: { variation: 1 }, offVariation: 0, version: 1, updatedAt: "" });
  const flags = {
    async getFlag() { return null; },
    async listFlags() { return []; },
    async upsertFlag() {},
    async removeFlag() {},
    async getConfig(_o: string, e: string) { return configs.get(e) ?? null; },
    async setConfig(c: FlagConfig) { configs.set(c.envId, c); },
    async removeConfig() {},
    async getEnvSnapshot() { return { envId: "", flags: {}, configs: {}, segments: {}, version: 0 }; },
  } as unknown as FakeFlags;
  // Target env "prod" is ungated → the copy applies immediately.
  const envs = new FakeEnvs({ id: "prod", orgId: "o1", projectId: "p1", key: "production", name: "Production", requireApproval: false, createdAt: "", updatedAt: "" });
  const deps = makeDeps(envs, flags, new FakeCRs());

  const res = await copyTargeting(deps, admin, { flagKey: "f", fromEnvId: "staging", toEnvId: "prod" });
  assert.equal(res.applied, true);
  assert.equal(configs.get("prod")!.rules.length, 1); // rule copied from staging
  assert.equal(configs.get("prod")!.on, false); // on/off NOT copied
});

test("copyTargeting rejects copying an env onto itself", async () => {
  const deps = makeDeps(new FakeEnvs(makeEnv(false)), new FakeFlags(), new FakeCRs());
  await assert.rejects(
    () => copyTargeting(deps, admin, { flagKey: "f", fromEnvId: "prod", toEnvId: "prod" }),
    (e: unknown) => e instanceof DomainError && e.code === "VALIDATION",
  );
});

test("admin can toggle an environment's approval requirement; writer cannot", async () => {
  const envs = new FakeEnvs(makeEnv(true));
  const deps = makeDeps(envs, new FakeFlags(), new FakeCRs());
  await setEnvironmentApproval(deps, admin, { envId: "prod", requireApproval: false });
  assert.equal(envs.env.requireApproval, false);
  await assert.rejects(
    () => setEnvironmentApproval(deps, author, { envId: "prod", requireApproval: true }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});
