import { requireSession } from "@/lib/server/session";
import { ProjectSettings } from "@/components/project-settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { principal, projectId, projects } = await requireSession();
  const canManage = principal.role === "owner" || principal.role === "admin";
  const project = projects.find((p) => p.id === projectId);

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Project settings</h1>
        <p className="mt-1 text-sm text-muted">
          Rename or delete the{" "}
          <span className="font-medium text-text">{project?.name ?? "current"}</span> project.
        </p>
      </header>

      {!canManage ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          Only organization owners and admins can manage project settings.
        </div>
      ) : !project ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          No project selected.
        </div>
      ) : (
        <ProjectSettings
          projectId={project.id}
          name={project.name}
          projectKey={project.key}
          canDelete={projects.length > 1}
        />
      )}
    </div>
  );
}
