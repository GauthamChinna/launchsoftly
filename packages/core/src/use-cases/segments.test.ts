import assert from "node:assert/strict";
import { test } from "node:test";
import type { Principal, Segment } from "@launchsoftly/types";
import type { AuditLog, Clock, IdGenerator, SegmentRepository } from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import { createSegment, deleteSegment, listSegments, updateSegment } from "./segments.js";
import { DomainError } from "../domain/errors.js";

class FakeSegments implements SegmentRepository {
  s = new Map<string, Segment>();
  private k(o: string, p: string, key: string) { return `${o}/${p}/${key}`; }
  async get(o: string, p: string, key: string) { return this.s.get(this.k(o, p, key)) ?? null; }
  async listByProject(o: string, p: string) { return [...this.s.values()].filter((x) => x.orgId === o && x.projectId === p); }
  async upsert(seg: Segment) { this.s.set(this.k(seg.orgId, seg.projectId, seg.key), seg); }
  async remove(o: string, p: string, key: string) { this.s.delete(this.k(o, p, key)); }
}

const clock: Clock = { now: () => "2026-07-01T00:00:00.000Z" };
const ids: IdGenerator = { newId: () => "id" };
const audit: AuditLog = { async append() {} };

function deps(segments: FakeSegments): UseCaseDeps {
  return {
    segments, clock, ids, audit,
    orgs: {} as never, projects: {} as never, envs: {} as never, flags: {} as never,
    members: {} as never, invitations: {} as never, sdkKeys: {} as never, hasher: {} as never,
    changeRequests: {} as never, insights: {} as never,
  };
}

const writer: Principal = { userId: "u1", orgId: "o1", role: "writer" };
const reader: Principal = { userId: "u2", orgId: "o1", role: "reader" };

test("create → update membership → list", async () => {
  const segs = new FakeSegments();
  const d = deps(segs);

  const created = await createSegment(d, writer, { projectId: "p1", key: "beta", name: "Beta testers" });
  assert.equal(created.included.length, 0);

  const updated = await updateSegment(d, writer, {
    projectId: "p1", key: "beta",
    included: ["user-1", "user-2", "user-1"], // dupe should be collapsed
    excluded: ["user-3"],
  });
  assert.deepEqual(updated.included, ["user-1", "user-2"]);
  assert.deepEqual(updated.excluded, ["user-3"]);

  const list = await listSegments(d, writer, "p1");
  assert.equal(list.length, 1);
  assert.equal(list[0]!.key, "beta");
});

test("duplicate key is rejected", async () => {
  const segs = new FakeSegments();
  const d = deps(segs);
  await createSegment(d, writer, { projectId: "p1", key: "beta", name: "Beta" });
  await assert.rejects(
    () => createSegment(d, writer, { projectId: "p1", key: "beta", name: "Beta 2" }),
    (e: unknown) => e instanceof DomainError && e.code === "ALREADY_EXISTS",
  );
});

test("reader cannot create segments (RBAC)", async () => {
  const segs = new FakeSegments();
  await assert.rejects(
    () => createSegment(deps(segs), reader, { projectId: "p1", key: "x", name: "X" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("invalid key rejected", async () => {
  const segs = new FakeSegments();
  await assert.rejects(
    () => createSegment(deps(segs), writer, { projectId: "p1", key: "Bad Key!", name: "X" }),
    (e: unknown) => e instanceof DomainError && e.code === "VALIDATION",
  );
});

test("delete removes the segment", async () => {
  const segs = new FakeSegments();
  const d = deps(segs);
  await createSegment(d, writer, { projectId: "p1", key: "beta", name: "Beta" });
  await deleteSegment(d, writer, "p1", "beta");
  assert.equal((await listSegments(d, writer, "p1")).length, 0);
});
