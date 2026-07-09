import Link from "next/link";
import { pageContext } from "@/lib/server/context";
import { listFlagRows, sweepDueChanges } from "@/lib/server/queries";
import { CreateFlagButton } from "@/components/create-flag-dialog";
import { FlagsBrowser } from "@/components/flags-browser";

export const dynamic = "force-dynamic";

export default async function FlagsPage() {
  await sweepDueChanges();
  const { env } = await pageContext();
  const rows = await listFlagRows(env.id);
  const active = rows.filter((r) => !r.flag.archivedAt);
  const archived = rows.filter((r) => r.flag.archivedAt);
  const staleCount = active.filter((r) => r.stale.stale).length;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <header className="mb-6 flex items-end justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Feature flags</h1>
            <p className="mt-1 text-sm text-muted">
              {active.length} {active.length === 1 ? "flag" : "flags"} in{" "}
              <span className="font-medium text-text">{env.name}</span>
              {staleCount > 0 ? <span className="text-warning"> · {staleCount} may be stale</span> : null}
            </p>
          </div>
          <CreateFlagButton />
        </header>

        {active.length === 0 ? (
          <EmptyState />
        ) : (
          <FlagsBrowser
            envId={env.id}
            rows={active.map((r) => ({
              flagKey: r.flag.key,
              name: r.flag.name,
              kind: r.flag.kind,
              on: r.config?.on ?? false,
              hasConfig: !!r.config,
              ruleCount: r.config?.rules.length ?? 0,
              temporary: r.flag.temporary,
              stale: r.stale.stale,
              staleReasons: r.stale.reasons,
              tags: r.flag.tags,
            }))}
          />
        )}
      </div>

      {archived.length > 0 ? (
        <Link
          href="/flags/archived"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-text"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></svg>
          View {archived.length} archived {archived.length === 1 ? "flag" : "flags"}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
        </Link>
      ) : null}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-surface-2 text-subtle">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 21V4M4 4l7 2 9-2-2 6 2 6-9 2-7-2" />
        </svg>
      </div>
      <h2 className="mt-4 text-base font-semibold">No flags yet</h2>
      <p className="mt-1 max-w-sm text-sm text-muted">
        Create your first feature flag to control a release. It stays off everywhere
        until you turn it on — safe by default.
      </p>
      <div className="mt-5">
        <CreateFlagButton />
      </div>
    </div>
  );
}
