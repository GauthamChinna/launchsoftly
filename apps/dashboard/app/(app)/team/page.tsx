import { listAccessibleProjects, listInvitations, listMembers } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { requireSession } from "@/lib/server/session";
import { TeamManager } from "@/components/team-manager";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { principal } = await requireSession();
  const { deps } = getServices();

  const [members, invitations, projects] = await Promise.all([
    listMembers(deps, principal),
    listInvitations(deps, principal),
    listAccessibleProjects(deps, principal),
  ]);

  const canManage = principal.role === "owner" || principal.role === "admin";

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Team</h1>
        <p className="mt-1 text-sm text-muted">
          People with access to <span className="font-medium text-text">this organization</span>.
        </p>
      </header>

      <TeamManager
        currentUserId={principal.userId}
        canManage={canManage}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        members={members.map((m) => ({
          userId: m.userId,
          email: m.email ?? m.userId,
          role: m.role,
          projectIds: m.projectIds ?? [],
        }))}
        invitations={invitations.map((i) => ({ id: i.id, email: i.email, role: i.role }))}
      />
    </div>
  );
}
