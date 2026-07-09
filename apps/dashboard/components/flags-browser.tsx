"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FlagSwitch } from "@/components/flag-switch";

export interface FlagRowData {
  flagKey: string;
  name: string;
  kind: string;
  on: boolean;
  hasConfig: boolean;
  ruleCount: number;
  temporary: boolean;
  stale: boolean;
  staleReasons: string[];
  tags: string[];
}

export function FlagsBrowser({ rows, envId }: { rows: FlagRowData[]; envId: string }) {
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);

  const allTags = useMemo(() => [...new Set(rows.flatMap((r) => r.tags))].sort(), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeTag && !r.tags.includes(activeTag)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.flagKey.toLowerCase().includes(q) ||
        r.tags.some((t) => t.includes(q))
      );
    });
  }, [rows, query, activeTag]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search flags by name, key or tag…"
            className="w-full rounded-[var(--radius)] border border-border bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-primary"
          />
        </div>
        {allTags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {allTags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTag(activeTag === t ? null : t)}
                className={[
                  "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                  activeTag === t ? "border-primary bg-primary/10 text-text" : "border-border text-subtle hover:bg-surface-2",
                ].join(" ")}
              >
                {t}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong bg-surface px-5 py-10 text-center text-sm text-muted">
          No flags match “{query}{activeTag ? (query ? " · " : "") + activeTag : ""}”.
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          {filtered.map((r) => (
            <li key={r.flagKey} className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 last:border-b-0">
              <div className="min-w-0">
                <Link href={`/flags/${r.flagKey}`} className="flex flex-wrap items-center gap-2 text-sm font-semibold hover:underline">
                  {r.name}
                  {r.stale ? (
                    <span title={r.staleReasons.join(" · ")} className="rounded-full bg-[var(--warning)]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">stale</span>
                  ) : null}
                  {r.temporary ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-subtle">temporary</span> : null}
                  {r.tags.map((t) => (
                    <button key={t} type="button" onClick={(e) => { e.preventDefault(); setActiveTag(t); }} className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20">
                      {t}
                    </button>
                  ))}
                </Link>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-subtle">
                  <code className="font-mono">{r.flagKey}</code>
                  <span aria-hidden>·</span>
                  <span className="capitalize">{r.kind}</span>
                  {r.ruleCount > 0 ? <><span aria-hidden>·</span><span>{r.ruleCount} rule{r.ruleCount === 1 ? "" : "s"}</span></> : null}
                </div>
              </div>
              <FlagSwitch envId={envId} flagKey={r.flagKey} initialOn={r.on} disabled={!r.hasConfig} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
