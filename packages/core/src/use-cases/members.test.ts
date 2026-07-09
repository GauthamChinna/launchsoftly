import assert from "node:assert/strict";
import { test } from "node:test";
import type { Principal } from "@launchsoftly/types";
import type {
  AuditLog,
  Clock,
  IdGenerator,
  Invitation,
  InvitationRepository,
  MemberRepository,
  Membership,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import {
  acceptInvitationsForUser,
  changeMemberRole,
  inviteMember,
  removeMember,
} from "./members.js";
import { DomainError } from "../domain/errors.js";

class FakeMembers implements MemberRepository {
  m = new Map<string, Membership>();
  private k(o: string, u: string) { return `${o}__${u}`; }
  async get(o: string, u: string) { return this.m.get(this.k(o, u)) ?? null; }
  async listByOrg(o: string) { return [...this.m.values()].filter((x) => x.orgId === o); }
  async findByUserId(u: string) { return [...this.m.values()].filter((x) => x.userId === u); }
  async upsert(x: Membership) { this.m.set(this.k(x.orgId, x.userId), x); }
  async remove(o: string, u: string) { this.m.delete(this.k(o, u)); }
}

class FakeInvites implements InvitationRepository {
  i = new Map<string, Invitation>();
  async create(x: Invitation) { this.i.set(x.id, x); }
  async get(id: string) { return this.i.get(id) ?? null; }
  async listByOrg(o: string) { return [...this.i.values()].filter((x) => x.orgId === o); }
  async listPendingByEmail(e: string) {
    return [...this.i.values()].filter((x) => x.email === e && x.status === "pending");
  }
  async update(x: Invitation) { this.i.set(x.id, x); }
  async delete(id: string) { this.i.delete(id); }
}

let seq = 0;
const ids: IdGenerator = { newId: () => `inv_${++seq}` };
const clock: Clock = { now: () => "2026-07-01T00:00:00.000Z" };
const auditEvents: { action: string }[] = [];
const audit: AuditLog = { async append(e) { auditEvents.push(e); } };

function deps(members: FakeMembers, invitations: FakeInvites): UseCaseDeps {
  return {
    members, invitations, audit, clock, ids,
    hasher: {} as never, changeRequests: {} as never, insights: {} as never,
    orgs: {} as never, projects: {} as never, envs: {} as never,
    flags: {} as never, segments: {} as never, sdkKeys: {} as never,
  };
}

const owner: Principal = { userId: "owner1", orgId: "o1", role: "owner", email: "owner@o1.com" };
const reader: Principal = { userId: "reader1", orgId: "o1", role: "reader" };

function seedOwner(members: FakeMembers) {
  members.m.set("o1__owner1", { orgId: "o1", userId: "owner1", role: "owner", email: "owner@o1.com", createdAt: "" });
}

test("invite → accept converts a pending invite into a membership", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  const d = deps(members, invites);

  await inviteMember(d, owner, { email: "Teammate@Acme.com", role: "writer" });
  const pending = await invites.listByOrg("o1");
  assert.equal(pending.length, 1);
  assert.equal(pending[0]!.email, "teammate@acme.com"); // normalized
  assert.equal(pending[0]!.status, "pending");

  const joined = await acceptInvitationsForUser(d, { userId: "u_new", email: "teammate@acme.com" });
  assert.deepEqual(joined, ["o1"]);
  const membership = await members.get("o1", "u_new");
  assert.equal(membership?.role, "writer");
  assert.equal((await invites.get("inv_1"))?.status, "accepted");
});

test("reader cannot invite (RBAC)", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  await assert.rejects(
    () => inviteMember(deps(members, invites), reader, { email: "x@y.com", role: "reader" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("cannot invite an already-pending email", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  const d = deps(members, invites);
  await inviteMember(d, owner, { email: "dup@acme.com", role: "reader" });
  await assert.rejects(
    () => inviteMember(d, owner, { email: "dup@acme.com", role: "writer" }),
    (e: unknown) => e instanceof DomainError && e.code === "CONFLICT",
  );
});

test("inviting the owner role is rejected", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  await assert.rejects(
    () => inviteMember(deps(members, invites), owner, { email: "x@y.com", role: "owner" }),
    (e: unknown) => e instanceof DomainError && e.code === "VALIDATION",
  );
});

test("accept is idempotent for an existing member", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  const d = deps(members, invites);
  await inviteMember(d, owner, { email: "teammate@acme.com", role: "writer" });
  members.m.set("o1__u_new", { orgId: "o1", userId: "u_new", role: "admin", email: "teammate@acme.com", createdAt: "" });
  const joined = await acceptInvitationsForUser(d, { userId: "u_new", email: "teammate@acme.com" });
  assert.deepEqual(joined, []); // already a member — not re-added
  assert.equal((await members.get("o1", "u_new"))?.role, "admin"); // role untouched
});

test("changeMemberRole works but cannot touch the owner", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  members.m.set("o1__u2", { orgId: "o1", userId: "u2", role: "reader", email: "u2@o1.com", createdAt: "" });
  const d = deps(members, invites);

  await changeMemberRole(d, owner, { userId: "u2", role: "admin" });
  assert.equal((await members.get("o1", "u2"))?.role, "admin");

  await assert.rejects(
    () => changeMemberRole(d, owner, { userId: "owner1", role: "admin" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("removeMember blocks self-removal and owner removal", async () => {
  const members = new FakeMembers();
  const invites = new FakeInvites();
  seedOwner(members);
  members.m.set("o1__u2", { orgId: "o1", userId: "u2", role: "writer", email: "u2@o1.com", createdAt: "" });
  const d = deps(members, invites);

  await assert.rejects(
    () => removeMember(d, owner, "owner1"),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
  await removeMember(d, owner, "u2");
  assert.equal(await members.get("o1", "u2"), null);
});
