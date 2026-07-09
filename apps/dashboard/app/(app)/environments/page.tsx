import { pageContext } from "@/lib/server/context";
import { requireSession } from "@/lib/server/session";
import { EnvironmentsManager } from "@/components/environments-manager";

export const dynamic = "force-dynamic";

export default async function EnvironmentsPage() {
  const { principal, projectId, envs } = await pageContext();
  const session = await requireSession();
  const canManage = principal.role === "owner" || principal.role === "admin";
  const projectName = session.projects.find((p) => p.id === projectId)?.name ?? "this project";

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Environments</h1>
        <p className="mt-1 text-sm text-muted">
          Environments for the <span className="font-medium text-text">{projectName}</span> project. Each has its
          own flag states and SDK keys.
        </p>
      </header>

      {!canManage ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          Only organization owners and admins can manage environments.
        </div>
      ) : (
        <EnvironmentsManager
          envs={envs.map((e) => ({ id: e.id, name: e.name, key: e.key, requireApproval: e.requireApproval ?? false }))}
        />
      )}
    </div>
  );
}
