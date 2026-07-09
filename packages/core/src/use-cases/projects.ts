import type { Principal, ProjectId, Role } from "@launchsoftly/types";
import type { Membership, Project } from "../ports/index.js";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { alreadyExists, conflict, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

/** Standard environments seeded into every new project. Production is gated. */
export const DEFAULT_ENVIRONMENTS = [
  { key: "production", name: "Production", color: "#d5372f", requireApproval: true },
  { key: "staging", name: "Staging", color: "#b6791f", requireApproval: false },
  { key: "development", name: "Development", color: "#15935a", requireApproval: false },
] as const;

/** Whether a member may access a project's flags. owner/admin → all projects. */
export function canAccessProject(role: Role, membership: Membership | null, projectId: ProjectId): boolean {
  if (role === "owner" || role === "admin") return true;
  return !!membership?.projectIds?.includes(projectId);
}

/** Creates a project and seeds its environments. Admin/owner only. */
export async function createProject(
  deps: UseCaseDeps,
  principal: Principal,
  input: { key: string; name: string },
): Promise<Project> {
  authorize(principal, principal.orgId, "project.write");
  const key = input.key.trim();
  if (!KEY_RE.test(key)) throw validation("Invalid project key", { key, pattern: KEY_RE.source });

  const existing = await deps.projects.listByOrg(principal.orgId);
  if (existing.some((p) => p.key === key)) throw alreadyExists("Project", key);

  const now = deps.clock.now();
  const projectId = `${principal.orgId}__${key}`;
  const project: Project = {
    id: projectId, orgId: principal.orgId, key, name: input.name.trim(), createdAt: now, updatedAt: now,
  };
  await deps.projects.create(project);

  for (const env of DEFAULT_ENVIRONMENTS) {
    await deps.envs.create({
      id: `${projectId}__${env.key}`, orgId: principal.orgId, projectId, key: env.key,
      name: env.name, color: env.color, requireApproval: env.requireApproval, createdAt: now, updatedAt: now,
    });
  }

  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "project.create",
    targetType: "project", targetId: key, after: { name: project.name }, at: now,
  });
  return project;
}

/** Projects the principal can access: all for owner/admin, else their assigned set. */
export async function listAccessibleProjects(deps: UseCaseDeps, principal: Principal): Promise<Project[]> {
  authorize(principal, principal.orgId, "project.read");
  const all = await deps.projects.listByOrg(principal.orgId);
  if (principal.role === "owner" || principal.role === "admin") {
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }
  const membership = await deps.members.get(principal.orgId, principal.userId);
  const allowed = new Set(membership?.projectIds ?? []);
  return all.filter((p) => allowed.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function renameProject(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; name: string },
): Promise<Project> {
  authorize(principal, principal.orgId, "project.write");
  const project = await deps.projects.get(principal.orgId, input.projectId);
  if (!project) throw notFound("Project", input.projectId);

  const now = deps.clock.now();
  const next: Project = { ...project, name: input.name.trim(), updatedAt: now };
  await deps.projects.update(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "project.rename",
    targetType: "project", targetId: project.key, before: { name: project.name }, after: { name: next.name }, at: now,
  });
  return next;
}

/**
 * Deletes a project and everything under it — flags, per-env configs, segments,
 * SDK keys and environments — and unassigns it from any restricted member. An
 * org must keep at least one project.
 */
export async function deleteProject(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId },
): Promise<void> {
  authorize(principal, principal.orgId, "project.write");
  const project = await deps.projects.get(principal.orgId, input.projectId);
  if (!project) throw notFound("Project", input.projectId);

  const all = await deps.projects.listByOrg(principal.orgId);
  if (all.length <= 1) throw conflict("An organization must keep at least one project");

  const envs = await deps.envs.listByProject(principal.orgId, input.projectId);
  const flags = await deps.flags.listFlags(principal.orgId, input.projectId);

  // Flags + their per-env configs.
  for (const flag of flags) {
    for (const env of envs) await deps.flags.removeConfig(principal.orgId, env.id, flag.key);
    await deps.flags.removeFlag(principal.orgId, input.projectId, flag.key);
  }
  // Segments.
  for (const seg of await deps.segments.listByProject(principal.orgId, input.projectId)) {
    await deps.segments.remove(principal.orgId, input.projectId, seg.key);
  }
  // SDK keys + environments.
  for (const env of envs) {
    for (const key of await deps.sdkKeys.listByEnv(principal.orgId, env.id)) {
      await deps.sdkKeys.remove(key.keyHash);
    }
    await deps.envs.remove(principal.orgId, env.id);
  }
  // Unassign from restricted members.
  for (const m of await deps.members.listByOrg(principal.orgId)) {
    if (m.projectIds?.includes(input.projectId)) {
      await deps.members.upsert({ ...m, projectIds: m.projectIds.filter((p) => p !== input.projectId) });
    }
  }
  await deps.projects.remove(principal.orgId, input.projectId);

  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "project.delete",
    targetType: "project", targetId: project.key, before: { name: project.name }, at: deps.clock.now(),
  });
}

/** Sets which projects a member may access. Admin/owner only. No effect for
 *  owner/admin targets (they access everything regardless). */
export async function assignMemberProjects(
  deps: UseCaseDeps,
  principal: Principal,
  input: { userId: string; projectIds: ProjectId[] },
): Promise<Membership> {
  authorize(principal, principal.orgId, "member.write");
  const target = await deps.members.get(principal.orgId, input.userId);
  if (!target) throw notFound("Member", input.userId);

  const projectIds = [...new Set(input.projectIds)];
  const updated: Membership = { ...target, projectIds };
  await deps.members.upsert(updated);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "member.assignProjects",
    targetType: "member", targetId: input.userId, after: { projectIds }, at: deps.clock.now(),
  });
  return updated;
}
