import type { FlagInsights } from "@launchsoftly/core";

const REASON_LABEL: Record<string, string> = {
  OFF: "Flag off",
  TARGET_MATCH: "Individual target",
  RULE_MATCH: "Rule match",
  FALLTHROUGH: "Default (fallthrough)",
  ERROR: "Error / default",
};

/** Read-only insights for a flag in one environment. Server component. */
export function FlagInsightsPanel({
  envName,
  variations,
  insights,
}: {
  envName: string;
  variations: { index: number; label: string }[];
  insights: FlagInsights | null;
}) {
  const total = insights?.total ?? 0;

  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Insights <span className="font-normal text-subtle">· {envName}</span></h2>
        {insights?.lastEvaluatedAt ? (
          <span className="text-xs text-subtle">last evaluated {fmt(insights.lastEvaluatedAt)}</span>
        ) : null}
      </div>

      {total === 0 ? (
        <p className="mt-4 rounded-[var(--radius)] border border-dashed border-border-strong px-3 py-6 text-center text-sm text-muted">
          No evaluations recorded yet. Connect an SDK with a client key for this environment — it reports
          evaluations automatically.
        </p>
      ) : (
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums">{total.toLocaleString()}</span>
              <span className="text-xs text-muted">evaluations</span>
            </div>
            <p className="mt-3 text-xs font-medium uppercase tracking-wide text-subtle">By variation</p>
            <ul className="mt-2 flex flex-col gap-2">
              {variations.map((v) => {
                const count = insights?.byVariation[String(v.index)] ?? 0;
                return <Bar key={v.index} label={v.label} count={count} total={total} tone="primary" />;
              })}
              {insights?.byVariation["default"] ? (
                <Bar label="default (error)" count={insights.byVariation["default"]} total={total} tone="muted" />
              ) : null}
            </ul>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-subtle">By reason</p>
            <ul className="mt-2 flex flex-col gap-2">
              {Object.entries(insights?.byReason ?? {})
                .sort((a, b) => b[1] - a[1])
                .map(([reason, count]) => (
                  <Bar key={reason} label={REASON_LABEL[reason] ?? reason} count={count} total={total} tone="muted" />
                ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

function Bar({ label, count, total, tone }: { label: string; count: number; total: number; tone: "primary" | "muted" }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <li className="text-sm">
      <div className="flex items-center justify-between">
        <span className="truncate">{label}</span>
        <span className="tabular-nums text-muted">{count.toLocaleString()} · {pct}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={tone === "primary" ? "h-full rounded-full bg-primary" : "h-full rounded-full bg-border-strong"} style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

function fmt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
