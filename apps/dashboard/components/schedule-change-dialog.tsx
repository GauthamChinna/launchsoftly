"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleFlagAction } from "@/lib/server/actions";

export function ScheduleChangeButton({ envId, flagKey }: { envId: string; flagKey: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-border px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-surface-2"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        Schedule
      </button>
      {open ? <Dialog envId={envId} flagKey={flagKey} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Dialog({ envId, flagKey, onClose }: { envId: string; flagKey: string; onClose: () => void }) {
  const router = useRouter();
  const [on, setOn] = useState(true);
  const [when, setWhen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Default the datetime input to one hour from now, in local time.
  const defaultWhen = toLocalInput(new Date(Date.now() + 60 * 60 * 1000));

  function submit() {
    setError(null);
    const raw = when || defaultWhen;
    const at = new Date(raw);
    if (Number.isNaN(at.getTime())) return setError("Pick a valid date and time");
    if (at.getTime() <= Date.now()) return setError("Choose a time in the future");
    startTransition(async () => {
      const res = await toggleFlagAction({ envId, flagKey, on, scheduledFor: at.toISOString() });
      if (!res.ok) return setError(res.error ?? "Failed to schedule");
      onClose();
      router.push("/changes");
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="sched-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="sched-title" className="text-lg font-semibold">Schedule a change</h2>
        <p className="mt-1 text-sm text-muted">Applies automatically at the chosen time. In an approval-gated environment it still needs approval first.</p>

        <div className="mt-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Action</span>
            <div className="flex gap-2">
              {[{ v: true, l: "Turn ON" }, { v: false, l: "Turn OFF" }].map((o) => (
                <button key={o.l} type="button" onClick={() => setOn(o.v)} className={["flex-1 rounded-[var(--radius)] border px-3 py-2 text-sm font-medium transition-colors", on === o.v ? "border-primary bg-primary/10 text-text" : "border-border text-muted hover:bg-surface-2"].join(" ")}>{o.l}</button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">When</span>
            <input
              type="datetime-local"
              value={when || defaultWhen}
              onChange={(e) => setWhen(e.target.value)}
              className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </label>
          {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button type="button" onClick={submit} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Scheduling…" : "Schedule"}
          </button>
        </div>
      </div>
    </div>
  );
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
