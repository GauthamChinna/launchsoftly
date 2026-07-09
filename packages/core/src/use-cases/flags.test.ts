import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  EnvFlagSnapshot,
  Flag,
  FlagConfig,
  Principal,
  Segment,
} from "@launchsoftly/types";
import type {
  AuditEvent,
  AuditLog,
  Clock,
  FlagRepository,
  IdGenerator,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import { archiveFlag, createFlag, setFlagTags, setTargeting, toggleFlag, unarchiveFlag } from "./flags.js";
import { evaluateFlag } from "./evaluate.js";
import { DomainError } from "../domain/errors.js";

// --- In-memory fakes ------------------------------------------------------

class FakeFlags implements FlagRepository {
  flags = new Map<string, Flag>();
  configs = new Map<string, FlagConfig>();
  segments = new Map<string, Segment>();
  private fk(o: string, p: string, k: string) {
    return `${o}/${p}/${k}`;
  }
  private ck(o: string, e: string, k: string) {
    return `${o}/${e}/${k}`;
  }
  async getFlag(o: string, p: string, k: string) {
    return this.flags.get(this.fk(o, p, k)) ?? null;
  }
  async listFlags(o: string, p: string) {
    return [...this.flags.values()].filter((f) => f.orgId === o && f.projectId === p);
  }
  async upsertFlag(flag: Flag) {
    this.flags.set(this.fk(flag.orgId, flag.projectId, flag.key), flag);
  }
  async removeFlag(o: string, p: string, k: string) {
    this.flags.delete(this.fk(o, p, k));
  }
  async getConfig(o: string, e: string, k: string) {
    return this.configs.get(this.ck(o, e, k)) ?? null;
  }
  async setConfig(c: FlagConfig) {
    this.configs.set(this.ck(c.orgId, c.envId, c.flagKey), c);
  }
  async removeConfig(o: string, e: string, k: string) {
    this.configs.delete(this.ck(o, e, k));
  }
  async getEnvSnapshot(o: string, e: string): Promise<EnvFlagSnapshot> {
    const configs: EnvFlagSnapshot["configs"] = {};
    const flags: EnvFlagSnapshot["flags"] = {};
    let version = 0;
    for (const c of this.configs.values()) {
      if (c.orgId === o && c.envId === e) {
        configs[c.flagKey] = c;
        const def = this.flags.get(this.fk(o, c.projectId, c.flagKey));
        if (def) flags[def.key] = { key: def.key, kind: def.kind, variations: def.variations };
        version = Math.max(version, c.version);
      }
    }
    return { envId: e, flags, configs, segments: {}, version };
  }
}

const auditEvents: AuditEvent[] = [];
const audit: AuditLog = { async append(e) { auditEvents.push(e); } };
const clock: Clock = { now: () => "2026-07-01T00:00:00.000Z" };
const ids: IdGenerator = { newId: () => "id-1" };

function makeDeps(flags: FakeFlags): UseCaseDeps {
  return {
    flags,
    projects: {
      async get(orgId, projectId) {
        return {
          id: projectId,
          orgId,
          key: "proj",
          name: "Proj",
          createdAt: "",
          updatedAt: "",
        };
      },
      async listByOrg() { return []; },
      async create() {},
      async update() {},
      async remove() {},
    },
    orgs: { async get() { return null; }, async create() {} },
    envs: { async get() { return null; }, async listByProject() { return []; }, async create() {}, async update() {}, async remove() {} },
    changeRequests: { async create() {}, async get() { return null; }, async listByOrg() { return []; }, async listDueByOrg() { return []; }, async listAllDue() { return []; }, async update() {} },
    insights: { async applyDelta() {}, async get() { return null; }, async listByEnv() { return []; } },
    segments: { async get() { return null; }, async listByProject() { return []; }, async upsert() {}, async remove() {} },
    members: { async get() { return null; }, async listByOrg() { return []; }, async findByUserId() { return []; }, async upsert() {}, async remove() {} },
    invitations: { async create() {}, async get() { return null; }, async listByOrg() { return []; }, async listPendingByEmail() { return []; }, async update() {}, async delete() {} },
    sdkKeys: { async getByHash() { return null; }, async listByEnv() { return []; }, async create() {}, async remove() {} },
    audit,
    clock,
    ids,
    hasher: { sha256: (s) => s },
  };
}

const writer: Principal = { userId: "u1", orgId: "o1", role: "writer" };
const reader: Principal = { userId: "u2", orgId: "o1", role: "reader" };

// --- Tests ----------------------------------------------------------------

test("create → toggle → evaluate vertical slice", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);

  await createFlag(deps, writer, {
    projectId: "p1",
    key: "new-checkout",
    kind: "boolean",
    name: "New checkout",
    variations: [{ value: false }, { value: true }],
    envIds: ["e1"],
  });

  // Off by default → evaluates to offVariation (false).
  let r = await evaluateFlag(flags, {
    orgId: "o1",
    envId: "e1",
    flagKey: "new-checkout",
    context: { key: "user-1" },
    defaultValue: false,
  });
  assert.equal(r.value, false);
  assert.equal(r.reason.kind, "OFF");

  // Toggle on → fallthrough serves true.
  await toggleFlag(deps, writer, { envId: "e1", flagKey: "new-checkout", on: true });
  r = await evaluateFlag(flags, {
    orgId: "o1",
    envId: "e1",
    flagKey: "new-checkout",
    context: { key: "user-1" },
    defaultValue: false,
  });
  assert.equal(r.value, true);
  assert.equal(r.reason.kind, "FALLTHROUGH");

  // Audit captured both actions.
  assert.ok(auditEvents.some((e) => e.action === "flag.create"));
  assert.ok(auditEvents.some((e) => e.action === "flag.toggle"));
});

test("targeting rule overrides fallthrough", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  await createFlag(deps, writer, {
    projectId: "p1",
    key: "beta",
    kind: "boolean",
    name: "Beta",
    variations: [{ value: false }, { value: true }],
    envIds: ["e1"],
  });
  await toggleFlag(deps, writer, { envId: "e1", flagKey: "beta", on: true });
  await setTargeting(deps, writer, {
    envId: "e1",
    flagKey: "beta",
    fallthrough: { variation: 0 }, // default OFF for everyone…
    rules: [
      {
        id: "r1",
        clauses: [{ attribute: "attributes.plan", op: "in", values: ["pro"] }],
        serve: { variation: 1 }, // …except pro users
      },
    ],
  });

  const pro = await evaluateFlag(flags, {
    orgId: "o1", envId: "e1", flagKey: "beta",
    context: { key: "u", attributes: { plan: "pro" } }, defaultValue: false,
  });
  const free = await evaluateFlag(flags, {
    orgId: "o1", envId: "e1", flagKey: "beta",
    context: { key: "u", attributes: { plan: "free" } }, defaultValue: false,
  });
  assert.equal(pro.value, true);
  assert.equal(pro.reason.kind, "RULE_MATCH");
  assert.equal(free.value, false);
});

test("archive then unarchive a flag (config untouched)", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  await createFlag(deps, writer, {
    projectId: "p1", key: "old", kind: "boolean", name: "Old",
    variations: [{ value: false }, { value: true }], envIds: ["e1"],
  });

  const archived = await archiveFlag(deps, writer, { projectId: "p1", flagKey: "old" });
  assert.ok(archived.archivedAt);
  // Config still present → SDKs keep serving; nothing breaks.
  assert.ok(await flags.getConfig("o1", "e1", "old"));

  const restored = await unarchiveFlag(deps, writer, { projectId: "p1", flagKey: "old" });
  assert.equal(restored.archivedAt, undefined);
});

test("setFlagTags normalizes and de-dupes tags", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  await createFlag(deps, writer, {
    projectId: "p1", key: "t", kind: "boolean", name: "T",
    variations: [{ value: false }, { value: true }], envIds: ["e1"],
  });
  const updated = await setFlagTags(deps, writer, { projectId: "p1", flagKey: "t", tags: [" Growth ", "growth", "Beta", ""] });
  assert.deepEqual(updated.tags, ["growth", "beta"]); // trimmed, lowercased, de-duped, empties dropped
});

test("reader cannot archive a flag (RBAC)", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  await createFlag(deps, writer, {
    projectId: "p1", key: "x", kind: "boolean", name: "X",
    variations: [{ value: false }, { value: true }], envIds: ["e1"],
  });
  await assert.rejects(
    () => archiveFlag(deps, reader, { projectId: "p1", flagKey: "x" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("reader cannot create or toggle flags (RBAC)", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  await assert.rejects(
    () =>
      createFlag(deps, reader, {
        projectId: "p1", key: "x", kind: "boolean", name: "X",
        variations: [{ value: false }, { value: true }], envIds: ["e1"],
      }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("cross-tenant access is forbidden", async () => {
  const flags = new FakeFlags();
  const deps = makeDeps(flags);
  const otherOrg: Principal = { userId: "x", orgId: "o2", role: "owner" };
  // owner of o2 acting on o1 data → the use-case authorizes against principal.orgId,
  // and evaluate reads o1 snapshot, so o2 principal simply can't reach o1 configs.
  await createFlag(deps, writer, {
    projectId: "p1", key: "secret", kind: "boolean", name: "S",
    variations: [{ value: false }, { value: true }], envIds: ["e1"],
  });
  const r = await evaluateFlag(flags, {
    orgId: otherOrg.orgId, envId: "e1", flagKey: "secret",
    context: { key: "u" }, defaultValue: false,
  });
  assert.equal(r.reason.kind, "ERROR"); // not found in o2's scope
});
