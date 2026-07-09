import type { ReactNode } from "react";
import { Sidebar } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { EnvSwitcher } from "@/components/env-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { getCurrentEnv } from "@/lib/current-env";
import { requireSession } from "@/lib/server/session";
import { listEnvironments } from "@/lib/server/services";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const canManageProjects = session.principal.role === "owner" || session.principal.role === "admin";
  const hasProject = session.projectId !== "";
  const envs = hasProject ? await listEnvironments(session.principal.orgId, session.projectId) : [];
  const current = hasProject ? await getCurrentEnv(envs) : null;

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        orgs={session.orgs}
        currentOrgId={session.principal.orgId}
        projects={session.projects}
        currentProjectId={session.projectId}
        canCreateProject={canManageProjects}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface px-6">
          <div className="flex items-center gap-3">
            {current ? (
              <>
                <span className="text-xs font-medium uppercase tracking-wide text-subtle">Environment</span>
                <EnvSwitcher envs={envs} currentId={current.id} />
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <SignOutButton email={session.principal.email} />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-5xl px-6 py-8">
            {hasProject ? children : <NoProjectAccess />}
          </div>
        </main>
      </div>
    </div>
  );
}

function NoProjectAccess() {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center">
      <h2 className="text-base font-semibold">No project access</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
        You haven’t been added to any project in this organization yet. Ask an owner or admin
        to assign you a project from the Team page.
      </p>
    </div>
  );
}
