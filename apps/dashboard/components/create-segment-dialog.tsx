"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createSegmentAction } from "@/lib/server/segment-actions";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export function CreateSegmentButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast shadow-sm transition-colors hover:bg-primary-hover"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        New segment
      </button>
      {open ? <Dialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Dialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const autoKey = keyTouched ? key : slugify(name);

  function submit() {
    setError(null);
    if (!name.trim()) return setError("Name is required");
    if (!KEY_RE.test(autoKey)) return setError("Key must be lowercase letters, numbers, - _ .");
    const desc = description.trim();
    startTransition(async () => {
      const res = await createSegmentAction({ key: autoKey, name, ...(desc ? { description: desc } : {}) });
      if (!res.ok) return setError(res.error ?? "Failed to create segment");
      onClose();
      router.push(`/segments/${autoKey}`);
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="seg-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="seg-title" className="text-lg font-semibold">Create segment</h2>
        <div className="mt-5 flex flex-col gap-4">
          <Field label="Name">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Beta testers" className="seg-input" />
          </Field>
          <Field label="Key" hint="Referenced by rules. Immutable.">
            <input value={autoKey} onChange={(e) => { setKeyTouched(true); setKey(e.target.value); }} placeholder="beta-testers" className="seg-input font-mono text-[13px]" />
          </Field>
          <Field label="Description" hint="optional">
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Users enrolled in the beta program" className="seg-input" />
          </Field>
          {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button type="button" onClick={submit} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Creating…" : "Create segment"}
          </button>
        </div>
      </div>
      <style jsx>{`
        .seg-input { width: 100%; border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface); padding: 0.5rem 0.75rem; font-size: 14px; color: var(--text); outline: none; }
        .seg-input:focus { border-color: var(--primary); }
      `}</style>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}{hint ? <span className="ml-2 font-normal text-subtle">{hint}</span> : null}</span>
      {children}
    </label>
  );
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9-_.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}
