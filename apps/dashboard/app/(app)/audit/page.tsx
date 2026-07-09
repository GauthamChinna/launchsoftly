import { listAudit } from "@/lib/server/queries";
import { AuditLogView } from "@/components/audit-log-view";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const events = await listAudit();

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 text-sm text-muted">
          Every change across flags, projects, environments, and your team — newest first.
        </p>
      </header>

      {events.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          No activity yet. Changes you make will appear here.
        </div>
      ) : (
        <AuditLogView entries={events} />
      )}
    </div>
  );
}
