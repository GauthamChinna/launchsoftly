import assert from "node:assert/strict";
import { test } from "node:test";
import type { Principal } from "@launchsoftly/types";
import type {
  AuditLog,
  Clock,
  Environment,
  EnvRepository,
  IdGenerator,
  MemberRepository,
  Membership,
  Project,
  ProjectRepository,
} from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import {
  assignMemberProjects,
  canAccessProject,
  createProject,
  deleteProject,
  listAccessibleProjects,
  renameProject,
} from "./projects.js";
import { DomainError } from "../domain/errors.js";

class FakeProjects implements ProjectRepository {
  p = new Map<string, Project>();
  async get(o: string, id: string) { const x = this.p.get(id); return x && x.orgId === o ? x : null; }
  async listByOrg(o: string) { return [...this.p.values()].filter((x) => x.orgId === o); }
  async create(x: Project) { this.p.set(x.id, x); }
  async update(x: Project) { this.p.set(x.id, x); }
  async remove(_o: string, id: string) { this.p.delete(id); }
}
class FakeEnvs implements EnvRepository {
  e: Environment[] = [];
  async get() { return null; }
  async listByProject(o: string, p: string) { return this.e.filter((x) => x.orgId === o && x.projectId === p); }
  async create(x: Environment) { this.e.push(x); }
  async update() {}
  async remove() {}
}
class FakeMembers implements MemberRepository {
  m = new Map<string, Membership>();
  async get(o: string, u: string) { return this.m.get(`${o}/${u}`) ?? null; }
  async listByOrg(o: string) { return [...this.m.values()].filter((x) => x.orgId === o); }
  async findByUserId() { return []; }
  async upsert(x: Membership) { this.m.set(`${x.orgId}/${x.userId}`, x); }
  async remove() {}
}

const clock: Clock = { now: () => "2026-07-02T00:00:00.000Z" };
const ids: IdGenerator = { newId: () => "id" };
const audit: AuditLog = { async append() {} };

function deps(projects: FakeProjects, envs: FakeEnvs, members: FakeMembers): UseCaseDeps {
  return {
    projects, envs, members, clock, ids, audit,
    // Minimal fakes for the delete-project cascade (empty children).
    flags: { async listFlags() { return []; }, async removeConfig() {}, async removeFlag() {} } as never,
    segments: { async listByProject() { return []; }, async remove() {} } as never,
    sdkKeys: { async listByEnv() { return []; }, async remove() {} } as never,
    orgs: {} as never, invitations: {} as never,
    changeRequests: {} as never, insights: {} as never, hasher: {} as never,
  };
}

const owner: Principal = { userId: "o", orgId: "org1", role: "owner" };
const writer: Principal = { userId: "w", orgId: "org1", role: "writer" };
const reader: Principal = { userId: "r", orgId: "org1", role: "reader" };

test("admin/owner can create a project and it seeds 3 environments", async () => {
  const projects = new FakeProjects();
  const envs = new FakeEnvs();
  const d = deps(projects, envs, new FakeMembers());
  const p = await createProject(d, owner, { key: "mobile", name: "Mobile" });
  assert.equal(p.id, "org1__mobile");
  assert.equal((await envs.listByProject("org1", "org1__mobile")).length, 3);
});

test("writer cannot create a project (RBAC)", async () => {
  await assert.rejects(
    () => createProject(deps(new FakeProjects(), new FakeEnvs(), new FakeMembers()), writer, { key: "x", name: "X" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("duplicate project key is rejected", async () => {
  const projects = new FakeProjects();
  const d = deps(projects, new FakeEnvs(), new FakeMembers());
  await createProject(d, owner, { key: "web", name: "Web" });
  await assert.rejects(
    () => createProject(d, owner, { key: "web", name: "Web 2" }),
    (e: unknown) => e instanceof DomainError && e.code === "ALREADY_EXISTS",
  );
});

test("owner sees all projects; reader sees only assigned ones", async () => {
  const projects = new FakeProjects();
  const members = new FakeMembers();
  const d = deps(projects, new FakeEnvs(), members);
  await createProject(d, owner, { key: "a", name: "A" });
  await createProject(d, owner, { key: "b", name: "B" });

  assert.equal((await listAccessibleProjects(d, owner)).length, 2);

  // Reader with no assignment sees nothing.
  members.m.set("org1/r", { orgId: "org1", userId: "r", role: "reader", createdAt: "" });
  assert.equal((await listAccessibleProjects(d, reader)).length, 0);

  // Assign project A → reader now sees only A.
  await assignMemberProjects(d, owner, { userId: "r", projectIds: ["org1__a"] });
  const visible = await listAccessibleProjects(d, reader);
  assert.deepEqual(visible.map((p) => p.key), ["a"]);
});

test("rename updates the project name; writer cannot", async () => {
  const projects = new FakeProjects();
  const d = deps(projects, new FakeEnvs(), new FakeMembers());
  await createProject(d, owner, { key: "web", name: "Web" });
  const renamed = await renameProject(d, owner, { projectId: "org1__web", name: "Website" });
  assert.equal(renamed.name, "Website");
  await assert.rejects(
    () => renameProject(d, writer, { projectId: "org1__web", name: "X" }),
    (e: unknown) => e instanceof DomainError && e.code === "FORBIDDEN",
  );
});

test("delete removes a project, but not the last one", async () => {
  const projects = new FakeProjects();
  const members = new FakeMembers();
  const d = deps(projects, new FakeEnvs(), members);
  await createProject(d, owner, { key: "a", name: "A" });
  await createProject(d, owner, { key: "b", name: "B" });
  // A reader assigned to A → should be unassigned on delete.
  members.m.set("org1/r", { orgId: "org1", userId: "r", role: "reader", projectIds: ["org1__a"], createdAt: "" });

  await deleteProject(d, owner, { projectId: "org1__a" });
  assert.equal(await projects.get("org1", "org1__a"), null);
  assert.deepEqual((await members.get("org1", "r"))!.projectIds, []); // unassigned

  // Only "b" left → can't delete the last project.
  await assert.rejects(
    () => deleteProject(d, owner, { projectId: "org1__b" }),
    (e: unknown) => e instanceof DomainError && e.code === "CONFLICT",
  );
});

test("canAccessProject: owner/admin all, writer only assigned", () => {
  assert.equal(canAccessProject("owner", null, "p1"), true);
  assert.equal(canAccessProject("admin", null, "p1"), true);
  assert.equal(canAccessProject("writer", { orgId: "o", userId: "u", role: "writer", projectIds: ["p1"], createdAt: "" }, "p1"), true);
  assert.equal(canAccessProject("writer", { orgId: "o", userId: "u", role: "writer", projectIds: ["p2"], createdAt: "" }, "p1"), false);
  assert.equal(canAccessProject("reader", null, "p1"), false);
});
