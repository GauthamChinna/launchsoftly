import Link from "next/link";
import type { EnvInsights, VariationSlice } from "@/lib/server/queries";

/** Segment colors for the variation split — design tokens, in order. */
const SEGMENT = ["bg-primary", "bg-success", "bg-warning", "bg-info", "bg-danger"];
const DEFAULT_SEGMENT = "bg-border-strong";

function segmentClass(slice: VariationSlice): string {
  return slice.index === null ? DEFAULT_SEGMENT : SEGMENT[slice.index % SEGMENT.length]!;
}

const REASON_LABEL: Record<string, string> = {
  OFF: "Flag off",
  TARGET_MATCH: "Individual target",
  RULE_MATCH: "Rule match",
  FALLTHROUGH: "Default (fallthrough)",
  ERROR: "Error / default",
};

/** Environment-wide evaluation insights. Server component. */
export function InsightsDashboard({ envName, data }: { envName: string; data: EnvInsights }) {
  if (data.total === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center">
        <p className="text-sm font-medium">No evaluations recorded yet</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted">
          Connect an SDK with a client key for the <span className="font-medium text-text">{envName}</span> environment.
          It reports evaluations automatically, and per-flag traffic will appear here.
        </p>
      </div>
    );
  }

  const max = data.rows[0]?.total ?? 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Summary stats */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Evaluations" value={data.total.toLocaleString()} />
        <Stat label="Active flags" value={data.activeFlags.toLocaleString()} />
        <Stat label="Last evaluated" value={data.lastEvaluatedAt ? fmt(data.lastEvaluatedAt) : "—"} small />
      </div>

      <TrendChart daily={data.daily} />

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        {/* Per-flag ranking */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
          <h2 className="text-sm font-semibold">Evaluations by flag</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {data.rows.map((r) => {
              const barPct = max > 0 ? (r.total / max) * 100 : 0;
              const share = data.total > 0 ? Math.round((r.total / data.total) * 100) : 0;
              const active = r.variations.filter((v) => v.count > 0);
              return (
                <li key={r.flagKey} className="text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <Link
                      href={`/flags/${r.flagKey}`}
                      className="min-w-0 truncate font-medium hover:text-primary hover:underline"
                    >
                      {r.flagName}
                      {r.archived ? <span className="ml-2 text-xs font-normal text-subtle">archived</span> : null}
                    </Link>
                    <span className="shrink-0 tabular-nums text-muted">
                      {r.total.toLocaleString()} <span className="text-subtle">· {share}%</span>
                    </span>
                  </div>
                  {/* Bar length shows the flag's share of the busiest flag; segments show the variation split. */}
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${barPct}%` }}>
                      {active.map((v, idx) => (
                        <div
                          key={v.index ?? `d${idx}`}
                          className={segmentClass(v)}
                          style={{ width: `${r.total > 0 ? (v.count / r.total) * 100 : 0}%` }}
                          title={`${v.label}: ${v.count.toLocaleString()}`}
                        />
                      ))}
                    </div>
                  </div>
                  {/* Legend: one entry per served variation. */}
                  {active.length > 1 ? (
                    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      {active.map((v, idx) => {
                        const vpct = r.total > 0 ? Math.round((v.count / r.total) * 100) : 0;
                        return (
                          <li key={v.index ?? `d${idx}`} className="flex items-center gap-1.5 text-xs text-muted">
                            <span className={`size-2 shrink-0 rounded-full ${segmentClass(v)}`} aria-hidden />
                            <span className="truncate">{v.label}</span>
                            <span className="tabular-nums text-subtle">{vpct}%</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        {/* Reason breakdown */}
        <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
          <h2 className="text-sm font-semibold">Why flags served</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {Object.entries(data.byReason)
              .sort((a, b) => b[1] - a[1])
              .map(([reason, count]) => {
                const pct = data.total > 0 ? Math.round((count / data.total) * 100) : 0;
                return (
                  <li key={reason} className="text-sm">
                    <div className="flex items-center justify-between">
                      <span className="truncate">{REASON_LABEL[reason] ?? reason}</span>
                      <span className="tabular-nums text-muted">
                        {count.toLocaleString()} <span className="text-subtle">· {pct}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-border-strong" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** A 14-day evaluations trend as a compact bar chart. */
function TrendChart({ daily }: { daily: { date: string; count: number }[] }) {
  const max = Math.max(1, ...daily.map((d) => d.count));
  const windowTotal = daily.reduce((a, d) => a + d.count, 0);
  const peak = daily.reduce((a, d) => (d.count > a.count ? d : a), daily[0] ?? { date: "", count: 0 });

  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Evaluations · last 14 days</h2>
        <span className="text-xs text-subtle">
          {windowTotal === 0
            ? "no traffic in this window"
            : `${windowTotal.toLocaleString()} total · peak ${peak.count.toLocaleString()} on ${fmtDay(peak.date)}`}
        </span>
      </div>

      <div className="mt-4 flex h-24 items-stretch gap-1.5">
        {daily.map((d) => {
          const h = d.count > 0 ? Math.max(6, Math.round((d.count / max) * 100)) : 2;
          return (
            <div key={d.date} className="group relative flex flex-1 flex-col items-center justify-end">
              <div
                className={`w-full rounded-t ${d.count > 0 ? "bg-primary" : "bg-surface-2"}`}
                style={{ height: `${h}%` }}
              />
              {/* Hover tooltip */}
              <span className="pointer-events-none absolute -top-7 hidden whitespace-nowrap rounded bg-overlay px-2 py-1 text-[11px] text-text shadow-[var(--shadow)] group-hover:block">
                {d.count.toLocaleString()} · {fmtDay(d.date)}
              </span>
            </div>
          );
        })}
      </div>

      {/* Axis: first and last day of the window. */}
      <div className="mt-2 flex justify-between text-[11px] text-subtle">
        <span>{fmtDay(daily[0]?.date ?? "")}</span>
        <span>{fmtDay(daily[daily.length - 1]?.date ?? "")}</span>
      </div>
    </section>
  );
}

function Stat({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <p className="text-xs font-medium uppercase tracking-wide text-subtle">{label}</p>
      <p className={`mt-1.5 font-semibold tabular-nums ${small ? "text-base" : "text-2xl"}`}>{value}</p>
    </div>
  );
}

function fmt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Formats a `YYYY-MM-DD` key as a short "Mon D" label. */
function fmtDay(dateKey: string): string {
  if (!dateKey) return "";
  const d = new Date(`${dateKey}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? dateKey
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}
