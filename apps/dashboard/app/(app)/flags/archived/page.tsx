import Link from "next/link";
import { pageContext } from "@/lib/server/context";
import { listFlagRows } from "@/lib/server/queries";
import { ArchiveButton } from "@/components/archive-button";

export const dynamic = "force-dynamic";

export default async function ArchivedFlagsPage() {
  const { env } = await pageContext();
  const rows = await listFlagRows(env.id);
  const archived = rows
    .filter((r) => r.flag.archivedAt)
    .sort((a, b) => (a.flag.archivedAt! < b.flag.archivedAt! ? 1 : -1));

  return (
    <div>
      <header className="mb-6">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Link href="/flags" className="hover:text-text hover:underline">
            Flags
          </Link>
          <span aria-hidden className="text-subtle">
            /
          </span>
          <span className="text-text">Archived</span>
        </div>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">Archived flags</h1>
        <p className="mt-1 text-sm text-muted">
          Archived flags are hidden from the active list but still served to SDKs with their last
          configuration. Restore one to bring it back.
        </p>
      </header>

      {archived.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center text-sm text-muted">
          No archived flags. Archiving a flag from its detail page moves it here.
        </div>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          {archived.map((row) => (
            <li
              key={row.flag.key}
              className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/flags/${row.flag.key}`}
                    className="truncate text-sm font-medium hover:text-primary hover:underline"
                  >
                    {row.flag.name}
                  </Link>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-subtle">
                    {row.flag.kind}
                  </span>
                  {row.flag.temporary ? (
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-subtle">temporary</span>
                  ) : null}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                  <code className="font-mono">{row.flag.key}</code>
                  {row.flag.archivedAt ? <span>archived {fmt(row.flag.archivedAt)}</span> : null}
                  {row.flag.tags.length > 0 ? (
                    <span className="flex flex-wrap gap-1">
                      {row.flag.tags.map((t) => (
                        <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                          {t}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
              </div>
              <ArchiveButton flagKey={row.flag.key} archived variant="button" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function fmt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}
