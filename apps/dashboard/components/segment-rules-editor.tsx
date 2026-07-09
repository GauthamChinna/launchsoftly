"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ClauseOp, TargetingRule } from "@launchsoftly/types";
import { updateSegmentAction } from "@/lib/server/segment-actions";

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
];

interface EditableClause { attribute: string; op: ClauseOp; valuesText: string }
interface EditableRule { id: string; clauses: EditableClause[] }

/**
 * Rule-based segment membership: a context is in the segment if it matches ANY
 * rule (each rule's clauses are AND-ed). Explicit excluded keys still win.
 */
export function SegmentRulesEditor({
  segmentKey,
  canManage,
  initialRules,
}: {
  segmentKey: string;
  canManage: boolean;
  initialRules: TargetingRule[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [rules, setRules] = useState<EditableRule[]>(() =>
    initialRules.map((r) => ({
      id: r.id,
      clauses: r.clauses.map((c) => ({
        attribute: c.attribute.replace(/^attributes\./, ""),
        op: c.op,
        valuesText: c.values.join(", "),
      })),
    })),
  );

  function dirty() { setSaved(false); }
  function addRule() {
    setRules((r) => [...r, { id: crypto.randomUUID(), clauses: [{ attribute: "country", op: "in", valuesText: "" }] }]);
    dirty();
  }
  function addClause(ri: number) {
    setRules((rs) => rs.map((r, i) => i === ri ? { ...r, clauses: [...r.clauses, { attribute: "plan", op: "in", valuesText: "" }] } : r));
    dirty();
  }
  function updateClause(ri: number, ci: number, patch: Partial<EditableClause>) {
    setRules((rs) => rs.map((r, i) => i !== ri ? r : { ...r, clauses: r.clauses.map((c, j) => j === ci ? { ...c, ...patch } : c) }));
  }

  function save() {
    setError(null);
    const built: TargetingRule[] = rules.map((r) => ({
      id: r.id,
      clauses: r.clauses.map((c) => ({
        attribute: c.attribute.startsWith("attributes.") || ["key", "kind"].includes(c.attribute) ? c.attribute : `attributes.${c.attribute}`,
        op: c.op,
        values: c.valuesText.split(",").map((s) => coerce(s.trim())).filter((v) => v !== ""),
      })),
      serve: { variation: 0 }, // unused for segment membership
    }));
    startTransition(async () => {
      const res = await updateSegmentAction({ key: segmentKey, rules: built });
      if (!res.ok) { setError(res.error ?? "Failed to save"); return; }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className="size-2 rounded-full bg-primary" aria-hidden />
          Rules <span className="text-subtle">· match any</span>
        </h2>
        {canManage ? (
          <button type="button" onClick={save} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Saving…" : saved ? "Saved ✓" : "Save rules"}
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted">Contexts matching any rule join the segment (in addition to included keys).</p>
      {error ? <p className="mt-3 rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <div className="mt-3 flex flex-col gap-3" onChange={dirty}>
        {rules.length === 0 ? (
          <p className="rounded-[var(--radius)] border border-dashed border-border-strong px-3 py-4 text-center text-sm text-muted">No rules.</p>
        ) : null}
        {rules.map((rule, ri) => (
          <div key={rule.id} className="rounded-[var(--radius)] border border-border bg-surface-2 p-3">
            {rule.clauses.map((clause, ci) => (
              <div key={ci} className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-subtle">{ci === 0 ? "IF" : "AND"}</span>
                <input
                  value={clause.attribute}
                  onChange={(e) => updateClause(ri, ci, { attribute: e.target.value })}
                  disabled={!canManage}
                  placeholder="attribute"
                  className="w-28 rounded-md border border-border bg-surface px-2 py-1 font-mono text-[13px]"
                />
                <select value={clause.op} onChange={(e) => updateClause(ri, ci, { op: e.target.value as ClauseOp })} disabled={!canManage} className="rounded-md border border-border bg-surface px-2 py-1 text-sm">
                  {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <input
                  value={clause.valuesText}
                  onChange={(e) => updateClause(ri, ci, { valuesText: e.target.value })}
                  disabled={!canManage}
                  placeholder="IN, US"
                  className="min-w-32 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-sm"
                />
              </div>
            ))}
            {canManage ? (
              <div className="mt-2 flex items-center justify-between gap-2">
                <button type="button" onClick={() => addClause(ri)} className="text-xs font-medium text-primary hover:underline">+ Add condition</button>
                <button type="button" onClick={() => { setRules((rs) => rs.filter((_, i) => i !== ri)); dirty(); }} className="text-xs font-medium text-danger hover:underline">Remove rule</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {canManage ? (
        <button type="button" onClick={addRule} className="mt-3 text-sm font-medium text-primary hover:underline">+ Add rule</button>
      ) : null}
    </section>
  );
}

function coerce(s: string): string | number | boolean {
  if (s === "true") return true;
  if (s === "false") return false;
  if (s !== "" && !Number.isNaN(Number(s))) return Number(s);
  return s;
}
