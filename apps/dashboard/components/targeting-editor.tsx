"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ClauseOp, TargetingRule, Variation, VariationOrRollout } from "@launchsoftly/types";
import { setTargetingAction } from "@/lib/server/actions";

const OPS: { value: ClauseOp; label: string }[] = [
  { value: "in", label: "is one of" },
  { value: "notIn", label: "is not one of" },
  { value: "contains", label: "contains" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith", label: "ends with" },
  { value: "greaterThan", label: "greater than" },
  { value: "lessThan", label: "less than" },
  { value: "semVerGreaterThan", label: "version newer than" },
  { value: "semVerLessThan", label: "version older than" },
  { value: "semVerEqual", label: "version equals" },
  { value: "segmentMatch", label: "is in segment" },
];

interface EditableClause { attribute: string; op: ClauseOp; valuesText: string }
/** A serve is either a fixed variation or a weighted rollout (percent per variation). */
type EditableServe =
  | { kind: "variation"; variation: number }
  | { kind: "rollout"; weights: number[] };
interface EditableRule { id: string; clauses: EditableClause[]; serve: EditableServe }

// Weights in the model are hundred-thousandths (100% = 100000); the UI works in
// whole percents, so 1% = 1000.
const WEIGHT_PER_PERCENT = 1000;

function serveToEditable(s: VariationOrRollout, count: number): EditableServe {
  if (s.rollout) {
    const weights = Array.from({ length: count }, () => 0);
    for (const b of s.rollout.buckets) {
      if (b.variation >= 0 && b.variation < count) weights[b.variation] = Math.round(b.weight / WEIGHT_PER_PERCENT);
    }
    return { kind: "rollout", weights };
  }
  return { kind: "variation", variation: s.variation ?? 0 };
}

function editableToServe(s: EditableServe): VariationOrRollout {
  if (s.kind === "variation") return { variation: s.variation };
  return {
    rollout: {
      buckets: s.weights
        .map((percent, variation) => ({ variation, weight: Math.round(percent * WEIGHT_PER_PERCENT) }))
        .filter((b) => b.weight > 0),
    },
  };
}

const rolloutTotal = (s: EditableServe) => (s.kind === "rollout" ? s.weights.reduce((a, b) => a + (Number(b) || 0), 0) : 100);

export function TargetingEditor({
  envId,
  flagKey,
  variations,
  initialRules,
  initialFallthrough,
  initialOffVariation,
  segments,
}: {
  envId: string;
  flagKey: string;
  variations: Variation[];
  initialRules: TargetingRule[];
  initialFallthrough: VariationOrRollout;
  initialOffVariation: number;
  segments: { key: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [queued, setQueued] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleWhen, setScheduleWhen] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [rules, setRules] = useState<EditableRule[]>(() =>
    initialRules.map((r) => ({
      id: r.id,
      serve: serveToEditable(r.serve, variations.length),
      clauses: r.clauses.map((c) => ({
        attribute: c.attribute.replace(/^attributes\./, ""),
        op: c.op,
        valuesText: c.values.join(", "),
      })),
    })),
  );
  const [fallthrough, setFallthrough] = useState<EditableServe>(() => serveToEditable(initialFallthrough, variations.length));
  const [offVariation, setOffVariation] = useState(initialOffVariation);

  function variationLabel(i: number): string {
    const v = variations[i];
    return v?.name ?? String(v?.value ?? `variation ${i}`);
  }

  function dirty() { setSaved(false); }

  function addRule() {
    setRules((r) => [...r, { id: crypto.randomUUID(), serve: { kind: "variation", variation: variations.length - 1 }, clauses: [{ attribute: "country", op: "in", valuesText: "" }] }]);
    dirty();
  }

  function save(scheduledFor?: string) {
    setError(null);

    // Validate any rollouts add up to 100%.
    const bad = [...rules.map((r) => r.serve), fallthrough].some((s) => s.kind === "rollout" && rolloutTotal(s) !== 100);
    if (bad) { setError("Rollout percentages must add up to 100%."); return; }

    const built: TargetingRule[] = rules.map((r, idx) => ({
      id: r.id,
      clauses: r.clauses.map((c) =>
        c.op === "segmentMatch"
          ? { attribute: "", op: "segmentMatch" as ClauseOp, values: c.valuesText.trim() ? [c.valuesText.trim()] : [] }
          : {
              attribute: c.attribute.startsWith("attributes.") || ["key", "kind"].includes(c.attribute) ? c.attribute : `attributes.${c.attribute}`,
              op: c.op,
              values: c.valuesText.split(",").map((s) => coerce(s.trim())).filter((v) => v !== ""),
            },
      ),
      serve: editableToServe(r.serve),
      description: `rule ${idx + 1}`,
    }));

    setQueued(false);
    setScheduled(false);
    startTransition(async () => {
      const res = await setTargetingAction({
        envId, flagKey, rules: built, fallthrough: editableToServe(fallthrough), offVariation,
        ...(scheduledFor ? { scheduledFor } : {}),
      });
      if (!res.ok) { setError(res.error ?? "Failed to save"); return; }
      if (scheduledFor) { setScheduled(true); setScheduleOpen(false); }
      else if (res.applied === false) setQueued(true);
      else setSaved(true);
      router.refresh();
    });
  }

  function scheduleSave() {
    const raw = scheduleWhen || defaultScheduleWhen();
    const at = new Date(raw);
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) { setError("Choose a time in the future"); return; }
    save(at.toISOString());
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Targeting</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setScheduleOpen((v) => !v); setError(null); }}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-border px-2.5 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-surface-2 disabled:opacity-60"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            Schedule
          </button>
          <button
            type="button"
            onClick={() => save()}
            disabled={pending}
            className="rounded-[var(--radius)] bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60"
          >
            {pending ? "Saving…" : queued ? "Submitted ✓" : scheduled ? "Scheduled ✓" : saved ? "Saved ✓" : "Save changes"}
          </button>
        </div>
      </div>

      {scheduleOpen ? (
        <div className="mt-3 flex flex-wrap items-end gap-3 rounded-[var(--radius)] border border-border bg-surface-2 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">Apply this targeting at</span>
            <input
              type="datetime-local"
              value={scheduleWhen || defaultScheduleWhen()}
              onChange={(e) => setScheduleWhen(e.target.value)}
              className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-primary"
            />
          </label>
          <button type="button" onClick={scheduleSave} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Scheduling…" : "Schedule change"}
          </button>
          <p className="w-full text-xs text-subtle">In an approval-gated environment the scheduled change still needs approval first.</p>
        </div>
      ) : null}

      {scheduled ? <p className="mt-3 rounded-[var(--radius)] bg-[var(--warning)]/10 px-3 py-2 text-sm text-warning">Targeting change scheduled — see <span className="font-medium">Changes</span>.</p> : null}
      {queued ? <p className="mt-3 rounded-[var(--radius)] bg-[var(--warning)]/10 px-3 py-2 text-sm text-warning">This environment requires approval — your change was submitted for review.</p> : null}
      {error ? <p className="mt-3 rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-subtle">Rules (first match wins)</p>
      <div className="mt-2 flex flex-col gap-3">
        {rules.length === 0 ? (
          <p className="rounded-[var(--radius)] border border-dashed border-border-strong px-3 py-4 text-center text-sm text-muted">
            No rules. Everyone gets the default below.
          </p>
        ) : null}

        {rules.map((rule, ri) => (
          <div key={rule.id} className="rounded-[var(--radius)] border border-border bg-surface-2 p-3" onChange={dirty}>
            {rule.clauses.map((clause, ci) => (
              <div key={ci} className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-subtle">{ci === 0 ? "IF" : "AND"}</span>
                {clause.op !== "segmentMatch" ? (
                  <input
                    value={clause.attribute}
                    onChange={(e) => updateClause(setRules, ri, ci, { attribute: e.target.value })}
                    placeholder="attribute"
                    className="w-28 rounded-md border border-border bg-surface px-2 py-1 font-mono text-[13px]"
                  />
                ) : (
                  <span className="text-xs font-medium text-subtle">context</span>
                )}
                <select
                  value={clause.op}
                  onChange={(e) => {
                    const op = e.target.value as ClauseOp;
                    const patch: Partial<EditableClause> = { op };
                    if (op === "segmentMatch" && !clause.valuesText) patch.valuesText = segments[0]?.key ?? "";
                    updateClause(setRules, ri, ci, patch);
                  }}
                  className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
                >
                  {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {clause.op === "segmentMatch" ? (
                  segments.length === 0 ? (
                    <span className="text-xs text-danger">No segments — create one first</span>
                  ) : (
                    <select
                      value={clause.valuesText}
                      onChange={(e) => updateClause(setRules, ri, ci, { valuesText: e.target.value })}
                      className="min-w-32 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-sm"
                    >
                      {segments.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                    </select>
                  )
                ) : (
                  <input
                    value={clause.valuesText}
                    onChange={(e) => updateClause(setRules, ri, ci, { valuesText: e.target.value })}
                    placeholder="IN, US"
                    className="min-w-32 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-sm"
                  />
                )}
              </div>
            ))}
            <div className="mt-2 flex items-start justify-between gap-2">
              <RolloutControl
                serve={rule.serve}
                variations={variations}
                variationLabel={variationLabel}
                onChange={(s) => { setRules((rs) => rs.map((r, i) => i === ri ? { ...r, serve: s } : r)); dirty(); }}
              />
              <button type="button" onClick={() => { setRules((rs) => rs.filter((_, i) => i !== ri)); dirty(); }} className="shrink-0 text-xs font-medium text-danger hover:underline">
                Remove rule
              </button>
            </div>
          </div>
        ))}
      </div>

      <button type="button" onClick={addRule} className="mt-3 text-sm font-medium text-primary hover:underline">
        + Add rule
      </button>

      <div className="mt-6 grid gap-5 border-t border-border pt-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Default (when on, no rule matches)</span>
          <RolloutControl serve={fallthrough} variations={variations} variationLabel={variationLabel} onChange={(s) => { setFallthrough(s); dirty(); }} />
        </div>
        <DefaultSelect label="When flag is off, serve" value={offVariation} onChange={(v) => { setOffVariation(v); dirty(); }} variations={variations} labelFor={variationLabel} />
      </div>
    </section>
  );
}

/** Edits a serve: a single variation, or a weighted percentage rollout. */
function RolloutControl({ serve, variations, variationLabel, onChange }: {
  serve: EditableServe;
  variations: Variation[];
  variationLabel: (i: number) => string;
  onChange: (s: EditableServe) => void;
}) {
  const isRollout = serve.kind === "rollout";
  const total = rolloutTotal(serve);

  function toVariation() {
    const idx = serve.kind === "rollout" ? Math.max(0, serve.weights.findIndex((w) => w > 0)) : serve.variation;
    onChange({ kind: "variation", variation: idx });
  }
  function toRollout() {
    const weights = variations.map(() => 0);
    const idx = serve.kind === "variation" ? serve.variation : 0;
    weights[idx] = 100;
    onChange({ kind: "rollout", weights });
  }
  function setWeight(i: number, percent: number) {
    if (serve.kind !== "rollout") return;
    const weights = serve.weights.slice();
    weights[i] = Math.max(0, Math.min(100, Math.round(percent)));
    onChange({ kind: "rollout", weights });
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted">serve</span>
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
          <button type="button" onClick={toVariation} className={["rounded px-2 py-0.5 font-medium", !isRollout ? "bg-surface-2 text-text" : "text-subtle"].join(" ")}>Variation</button>
          <button type="button" onClick={toRollout} className={["rounded px-2 py-0.5 font-medium", isRollout ? "bg-surface-2 text-text" : "text-subtle"].join(" ")}>Rollout %</button>
        </div>
        {!isRollout ? (
          <select
            value={serve.variation}
            onChange={(e) => onChange({ kind: "variation", variation: Number(e.target.value) })}
            className="rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium"
          >
            {variations.map((_, vi) => <option key={vi} value={vi}>{variationLabel(vi)}</option>)}
          </select>
        ) : null}
      </div>

      {isRollout ? (
        <div className="rounded-md border border-border bg-surface p-2.5">
          <div className="flex flex-col gap-1.5">
            {variations.map((_, vi) => (
              <label key={vi} className="flex items-center gap-2 text-sm">
                <span className="w-24 shrink-0 truncate text-muted">{variationLabel(vi)}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={serve.weights[vi] ?? 0}
                  onChange={(e) => setWeight(vi, Number(e.target.value))}
                  className="w-16 rounded-md border border-border bg-surface-2 px-2 py-1 text-right text-sm tabular-nums"
                />
                <span className="text-xs text-subtle">%</span>
                <div className="ml-1 h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, serve.weights[vi] ?? 0)}%` }} />
                </div>
              </label>
            ))}
          </div>
          <div className={["mt-2 flex justify-between border-t border-border pt-1.5 text-xs font-medium", total === 100 ? "text-subtle" : "text-danger"].join(" ")}>
            <span>Total</span>
            <span className="tabular-nums">{total}%{total !== 100 ? " — must be 100%" : ""}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DefaultSelect({ label, value, onChange, variations, labelFor }: {
  label: string; value: number; onChange: (v: number) => void; variations: Variation[]; labelFor: (i: number) => string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm font-medium">
        {variations.map((_, vi) => <option key={vi} value={vi}>{labelFor(vi)}</option>)}
      </select>
    </label>
  );
}

function updateClause(
  setRules: React.Dispatch<React.SetStateAction<EditableRule[]>>,
  ri: number, ci: number, patch: Partial<EditableClause>,
) {
  setRules((rs) => rs.map((r, i) => i !== ri ? r : { ...r, clauses: r.clauses.map((c, j) => j === ci ? { ...c, ...patch } : c) }));
}

/** One hour from now, formatted for a datetime-local input in local time. */
function defaultScheduleWhen(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Coerce a CSV token to number/boolean when it clearly is one, else keep string. */
function coerce(s: string): string | number | boolean {
  if (s === "true") return true;
  if (s === "false") return false;
  if (s !== "" && !Number.isNaN(Number(s))) return Number(s);
  return s;
}
