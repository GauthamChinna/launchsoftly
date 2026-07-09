import { listSdkKeys } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { pageContext } from "@/lib/server/context";
import { requireSession } from "@/lib/server/session";
import { KeyManager } from "@/components/key-manager";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  const { principal, projectId, envs } = await pageContext();
  const session = await requireSession();
  const canManage = principal.role === "owner" || principal.role === "admin";
  const projectName = session.projects.find((p) => p.id === projectId)?.name ?? "this project";

  // Keys belong to a project, spread across its environments. Show them all,
  // grouped by environment, so it's clear which project + env each key is for.
  const groups = canManage
    ? await Promise.all(
        envs.map(async (env) => ({
          envId: env.id,
          envName: env.name,
          keys: await listSdkKeys(getServices().deps, principal, env.id),
        })),
      )
    : [];

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">SDK keys</h1>
        <p className="mt-1 text-sm text-muted">
          Keys for the <span className="font-medium text-text">{projectName}</span> project. Apps use
          these to connect to the gateway and receive that environment’s flags.
        </p>
      </header>

      {!canManage ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          Only organization owners and admins can view or manage SDK keys.
        </div>
      ) : (
        <KeyManager
          projectName={projectName}
          envs={envs.map((e) => ({ id: e.id, name: e.name }))}
          groups={groups}
        />
      )}
    </div>
  );
}
