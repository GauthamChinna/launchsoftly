import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { listAccessibleProjects } from "@launchsoftly/core";
import type { Principal, Role } from "@launchsoftly/types";
import { getServices } from "./services.js";

export const SESSION_COOKIE = "ls_session";
export const ORG_COOKIE = "ls_org";
export const PROJECT_COOKIE = "ls_project";

export interface OrgSummary {
  id: string;
  name: string;
  role: Role;
}

export interface ProjectSummary {
  id: string;
  name: string;
  key: string;
}

export interface Session {
  principal: Principal;
  /** Active project id, or "" when the member has access to no project. */
  projectId: string;
  /** All orgs this user belongs to — for the org switcher. */
  orgs: OrgSummary[];
  /** Projects the user can access in the active org — for the project switcher. */
  projects: ProjectSummary[];
}

/**
 * Resolves the current session: active org (cookie among memberships), the role
 * there, and the accessible projects (all for owner/admin, else the member's
 * assigned set) with the active project chosen by the `ls_project` cookie.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const store = await cookies();
  const cookie = store.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;

  try {
    const { auth, deps } = getServices();
    const identity = await auth.verify(cookie);

    const memberships = await deps.members.findByUserId(identity.userId);
    if (memberships.length === 0) return null;

    const requestedOrg = store.get(ORG_COOKIE)?.value;
    const active =
      memberships.find((m) => m.orgId === requestedOrg) ??
      memberships.find((m) => m.orgId === identity.orgId) ??
      memberships[0]!;

    const principal: Principal = {
      userId: identity.userId,
      orgId: active.orgId,
      role: active.role,
      ...(identity.email ?? active.email ? { email: identity.email ?? active.email } : {}),
    };

    // Accessible projects + active project from cookie.
    const accessible = await listAccessibleProjects(deps, principal);
    const projects: ProjectSummary[] = accessible.map((p) => ({ id: p.id, name: p.name, key: p.key }));
    const requestedProject = store.get(PROJECT_COOKIE)?.value;
    const activeProject = projects.find((p) => p.id === requestedProject) ?? projects[0];

    const orgs: OrgSummary[] = await Promise.all(
      memberships.map(async (m) => {
        const org = await deps.orgs.get(m.orgId);
        return { id: m.orgId, name: org?.name ?? m.orgId, role: m.role };
      }),
    );

    return { principal, projectId: activeProject?.id ?? "", orgs, projects };
  } catch {
    return null;
  }
});

/** Guard for protected routes/actions: redirects to /login when unauthenticated. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
