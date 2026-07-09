import { listChangeRequests } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { pageContext } from "@/lib/server/context";
import { sweepDueChanges } from "@/lib/server/queries";
import { ChangesManager } from "@/components/changes-manager";

export const dynamic = "force-dynamic";

export default async function ChangesPage() {
  await sweepDueChanges();
  const { principal, envs } = await pageContext();
  const requests = await listChangeRequests(getServices().deps, principal);

  const canReview = principal.role === "owner" || principal.role === "admin";
  const envMeta = envs.map((e) => ({ id: e.id, name: e.name, requireApproval: e.requireApproval ?? false }));

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Change requests</h1>
        <p className="mt-1 text-sm text-muted">
          Changes to approval-gated environments are reviewed here before they go live.
        </p>
      </header>

      <ChangesManager
        currentUserId={principal.userId}
        canReview={canReview}
        canManageEnv={canReview}
        envs={envMeta}
        requests={requests.map((r) => ({
          id: r.id,
          flagKey: r.flagKey,
          envId: r.envId,
          status: r.status,
          change: r.change,
          scheduledFor: r.scheduledFor ?? null,
          description: r.description ?? null,
          requestedBy: r.requestedByEmail ?? r.requestedBy,
          requestedByUserId: r.requestedBy,
          requestedAt: r.requestedAt,
          reviewedBy: r.reviewedByEmail ?? r.reviewedBy ?? null,
          reviewNote: r.reviewNote ?? null,
        }))}
      />
    </div>
  );
}
