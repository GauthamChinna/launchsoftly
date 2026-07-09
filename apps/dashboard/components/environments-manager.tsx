"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createEnvironmentAction,
  removeEnvironmentAction,
  renameEnvironmentAction,
} from "@/lib/server/environment-actions";
import { setEnvApprovalAction } from "@/lib/server/change-actions";

interface EnvRow { id: string; name: string; key: string; requireApproval: boolean }
const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export function EnvironmentsManager({ envs }: { envs: EnvRow[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Action failed");
      else router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast shadow-sm hover:bg-primary-hover"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Add environment
        </button>
      </div>

      <ul className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
        {envs.map((env) => (
          <EnvRowItem
            key={env.id}
            env={env}
            pending={pending}
            canRemove={envs.length > 1}
            onRename={(name) => run(() => renameEnvironmentAction({ envId: env.id, name }))}
            onApproval={(v) => run(() => setEnvApprovalAction({ envId: env.id, requireApproval: v }))}
            onRemove={() => run(() => removeEnvironmentAction(env.id))}
          />
        ))}
      </ul>

      {dialogOpen ? (
        <AddEnvironmentDialog
          onClose={() => setDialogOpen(false)}
          onCreate={(key, name, requireApproval) => run(() => createEnvironmentAction({ key, name, requireApproval }))}
          pending={pending}
        />
      ) : null}
    </div>
  );
}

function EnvRowItem({
  env, pending, canRemove, onRename, onApproval, onRemove,
}: {
  env: EnvRow; pending: boolean; canRemove: boolean;
  onRename: (name: string) => void; onApproval: (v: boolean) => void; onRemove: () => void;
}) {
  const [name, setName] = useState(env.name);
  const dirty = name.trim() !== env.name && name.trim() !== "";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5 last:border-b-0">
      <div className="flex min-w-0 items-center gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (dirty) onRename(name.trim()); }}
          onKeyDown={(e) => { if (e.key === "Enter" && dirty) onRename(name.trim()); }}
          disabled={pending}
          className="w-40 rounded-[var(--radius)] border border-transparent bg-transparent px-2 py-1 text-sm font-medium hover:border-border focus:border-primary focus:bg-surface-2 outline-none"
        />
        <code className="font-mono text-xs text-subtle">{env.key}</code>
      </div>
      <div className="flex items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
          Require approval
          <input type="checkbox" checked={env.requireApproval} disabled={pending} onChange={(e) => onApproval(e.target.checked)} className="size-4 accent-[var(--primary)]" />
        </label>
        <button
          type="button"
          disabled={pending || !canRemove}
          title={canRemove ? "Delete environment" : "A project needs at least one environment"}
          onClick={() => { if (confirm(`Delete “${env.name}”? Its flag states and SDK keys will be removed.`)) onRemove(); }}
          className="rounded-md p-1.5 text-subtle transition-colors hover:bg-danger-bg hover:text-danger disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-subtle"
          aria-label={`Delete ${env.name}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
        </button>
      </div>
    </li>
  );
}

function AddEnvironmentDialog({
  onClose, onCreate, pending,
}: {
  onClose: () => void; onCreate: (key: string, name: string, requireApproval: boolean) => void; pending: boolean;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [touched, setTouched] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoKey = touched ? key : slugify(name);

  function submit() {
    setError(null);
    if (!name.trim()) return setError("Name is required");
    if (!KEY_RE.test(autoKey)) return setError("Key must be lowercase letters, numbers, - _ .");
    onCreate(autoKey, name, requireApproval);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="env-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="env-title" className="text-lg font-semibold">Add environment</h2>
        <p className="mt-1 text-sm text-muted">Every existing flag starts <strong>off</strong> in the new environment.</p>
        <div className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="QA" className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Key <span className="ml-2 font-normal text-subtle">Immutable.</span></span>
            <input value={autoKey} onChange={(e) => { setTouched(true); setKey(e.target.value); }} placeholder="qa" className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 font-mono text-[13px] outline-none focus:border-primary" />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} className="size-4 accent-[var(--primary)]" />
            Require approval for changes
          </label>
          {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button type="button" onClick={submit} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Adding…" : "Add environment"}
          </button>
        </div>
      </div>
    </div>
  );
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9-_.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}
