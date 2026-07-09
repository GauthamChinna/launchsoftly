"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteSegmentAction, updateSegmentAction } from "@/lib/server/segment-actions";

export function SegmentEditor({
  segmentKey,
  canManage,
  initialIncluded,
  initialExcluded,
}: {
  segmentKey: string;
  canManage: boolean;
  initialIncluded: string[];
  initialExcluded: string[];
}) {
  const router = useRouter();
  const [included, setIncluded] = useState(initialIncluded);
  const [excluded, setExcluded] = useState(initialExcluded);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function persist(next: { included?: string[]; excluded?: string[] }) {
    setError(null);
    startTransition(async () => {
      const res = await updateSegmentAction({ key: segmentKey, ...next });
      if (!res.ok) {
        setError(res.error ?? "Failed to save");
        // Revert to server state.
        setIncluded(initialIncluded);
        setExcluded(initialExcluded);
      } else {
        router.refresh();
      }
    });
  }

  function addTo(list: "included" | "excluded", value: string) {
    const key = value.trim();
    if (!key) return;
    if (list === "included") {
      if (included.includes(key)) return;
      const next = [...included, key];
      setIncluded(next);
      persist({ included: next });
    } else {
      if (excluded.includes(key)) return;
      const next = [...excluded, key];
      setExcluded(next);
      persist({ excluded: next });
    }
  }

  function removeFrom(list: "included" | "excluded", value: string) {
    if (list === "included") {
      const next = included.filter((k) => k !== value);
      setIncluded(next);
      persist({ included: next });
    } else {
      const next = excluded.filter((k) => k !== value);
      setExcluded(next);
      persist({ excluded: next });
    }
  }

  function remove() {
    if (!confirm(`Delete segment “${segmentKey}”? Flag rules referencing it will stop matching.`)) return;
    startTransition(async () => {
      const res = await deleteSegmentAction(segmentKey);
      if (!res.ok) setError(res.error ?? "Failed to delete");
      else router.push("/segments");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <KeyList
        title="Included keys"
        subtitle="Contexts whose key is listed here are in the segment."
        keys={included}
        canManage={canManage}
        pending={pending}
        tone="success"
        onAdd={(v) => addTo("included", v)}
        onRemove={(v) => removeFrom("included", v)}
      />
      <KeyList
        title="Excluded keys"
        subtitle="Always excluded — overrides inclusion and rules."
        keys={excluded}
        canManage={canManage}
        pending={pending}
        tone="danger"
        onAdd={(v) => addTo("excluded", v)}
        onRemove={(v) => removeFrom("excluded", v)}
      />

      {canManage ? (
        <div>
          <button type="button" onClick={remove} disabled={pending} className="text-sm font-medium text-danger hover:underline disabled:opacity-60">
            Delete segment
          </button>
        </div>
      ) : null}
    </div>
  );
}

function KeyList({
  title, subtitle, keys, canManage, pending, tone, onAdd, onRemove,
}: {
  title: string; subtitle: string; keys: string[]; canManage: boolean; pending: boolean;
  tone: "success" | "danger"; onAdd: (v: string) => void; onRemove: (v: string) => void;
}) {
  const [input, setInput] = useState("");
  const dot = tone === "success" ? "bg-success" : "bg-danger";

  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <span className={`size-2 rounded-full ${dot}`} aria-hidden />
        {title} <span className="text-subtle">· {keys.length}</span>
      </h2>
      <p className="mt-1 text-xs text-muted">{subtitle}</p>

      {canManage ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => { e.preventDefault(); onAdd(input); setInput(""); }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="context key, e.g. user_123"
            className="flex-1 rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2 font-mono text-[13px] outline-none focus:border-primary"
          />
          <button type="submit" disabled={pending || !input.trim()} className="rounded-[var(--radius)] border border-border px-3 py-2 text-sm font-medium text-muted hover:bg-surface-2 disabled:opacity-50">
            Add
          </button>
        </form>
      ) : null}

      {keys.length === 0 ? (
        <p className="mt-3 text-sm text-subtle">None yet.</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {keys.map((k) => (
            <li key={k} className="flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-1 pl-3 pr-1.5 font-mono text-xs">
              {k}
              {canManage ? (
                <button type="button" onClick={() => onRemove(k)} disabled={pending} aria-label={`Remove ${k}`} className="grid size-4 place-items-center rounded-full text-subtle hover:bg-danger-bg hover:text-danger">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
