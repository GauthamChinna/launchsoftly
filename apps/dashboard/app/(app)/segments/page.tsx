import Link from "next/link";
import { listSegments } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { pageContext } from "@/lib/server/context";
import { CreateSegmentButton } from "@/components/create-segment-dialog";

export const dynamic = "force-dynamic";

export default async function SegmentsPage() {
  const { principal, projectId } = await pageContext();
  const segments = await listSegments(getServices().deps, principal, projectId);
  const canManage = principal.role !== "reader";

  return (
    <div>
      <header className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Segments</h1>
          <p className="mt-1 text-sm text-muted">
            Reusable cohorts of contexts you can target from any flag.
          </p>
        </div>
        {canManage ? <CreateSegmentButton /> : null}
      </header>

      {segments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center">
          <h2 className="text-base font-semibold">No segments yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Group users into named cohorts — like “beta-testers” — then reference them
            from flag targeting rules instead of repeating the same conditions.
          </p>
          {canManage ? <div className="mt-5"><CreateSegmentButton /></div> : null}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          {segments.map((s) => (
            <li key={s.key} className="border-b border-border last:border-b-0">
              <Link href={`/segments/${s.key}`} className="flex items-center justify-between px-5 py-4 hover:bg-surface-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{s.name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-subtle">
                    <code className="font-mono">{s.key}</code>
                    {s.description ? <><span aria-hidden>·</span><span className="truncate">{s.description}</span></> : null}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted">
                  {s.included.length} included{s.rules.length > 0 ? ` · ${s.rules.length} rule${s.rules.length === 1 ? "" : "s"}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
