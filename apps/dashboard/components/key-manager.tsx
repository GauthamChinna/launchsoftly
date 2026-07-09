"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { SdkKeyView } from "@launchsoftly/core";
import type { SdkKeyType } from "@launchsoftly/types";
import { createSdkKeyAction, revokeSdkKeyAction } from "@/lib/server/sdk-key-actions";

interface EnvOption { id: string; name: string }
interface KeyGroup { envId: string; envName: string; keys: SdkKeyView[] }

export function KeyManager({
  projectName,
  envs,
  groups,
}: {
  projectName: string;
  envs: EnvOption[];
  groups: KeyGroup[];
}) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [revealed, setRevealed] = useState<{ name: string; type: SdkKeyType; plaintext: string; envName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function revoke(keyHash: string) {
    setError(null);
    startTransition(async () => {
      const res = await revokeSdkKeyAction(keyHash);
      if (!res.ok) setError(res.error ?? "Failed to revoke");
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
          Create key
        </button>
      </div>

      {revealed ? <RevealPanel reveal={revealed} onDismiss={() => setRevealed(null)} /> : null}

      {groups.map((group) => (
        <section key={group.envId} className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          <div className="flex items-center gap-2 border-b border-border px-5 py-3">
            <h2 className="text-sm font-semibold">{group.envName}</h2>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-subtle">{projectName}</span>
            <span className="text-subtle">· {group.keys.length}</span>
          </div>
          {group.keys.length === 0 ? (
            <p className="px-5 py-6 text-center text-sm text-muted">No keys in {group.envName} yet.</p>
          ) : (
            <ul>
              {group.keys.map((k) => <KeyRow key={k.keyHash} k={k} pending={pending} onRevoke={() => revoke(k.keyHash)} />)}
            </ul>
          )}
        </section>
      ))}

      {dialogOpen ? (
        <CreateKeyDialog
          envs={envs}
          onClose={() => setDialogOpen(false)}
          onCreated={(name, type, plaintext, envName) => { setRevealed({ name, type, plaintext, envName }); router.refresh(); }}
          onError={setError}
        />
      ) : null}
    </div>
  );
}

function KeyRow({ k, pending, onRevoke }: { k: SdkKeyView; pending: boolean; onRevoke: () => void }) {
  const [copied, setCopied] = useState(false);
  const copyable = k.type === "client" ? k.clientKey : undefined;

  async function copy() {
    if (!copyable) return;
    await navigator.clipboard.writeText(copyable);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <li className="flex items-center justify-between gap-4 border-b border-border px-5 py-3.5 last:border-b-0">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium">
          {k.name}
          <TypeBadge type={k.type} />
        </div>
        <code className="mt-0.5 block font-mono text-xs text-subtle">{k.maskedKey}</code>
      </div>
      <div className="flex items-center gap-2">
        {copyable ? (
          <button type="button" onClick={copy} className="rounded-[var(--radius)] border border-border px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface-2">
            {copied ? "Copied ✓" : "Copy"}
          </button>
        ) : null}
        <button
          type="button"
          disabled={pending}
          onClick={onRevoke}
          className="rounded-md p-1.5 text-subtle transition-colors hover:bg-danger-bg hover:text-danger"
          aria-label={`Revoke ${k.name}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
        </button>
      </div>
    </li>
  );
}

function TypeBadge({ type }: { type: SdkKeyType }) {
  const client = type === "client";
  return (
    <span
      className={[
        "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        client ? "bg-success-bg text-success" : "bg-danger-bg text-danger",
      ].join(" ")}
      title={client ? "Public — safe to embed in browsers/mobile" : "Secret — keep server-side only"}
    >
      {client ? "client · public" : "server · secret"}
    </span>
  );
}

function RevealPanel({ reveal, onDismiss }: { reveal: { name: string; type: SdkKeyType; plaintext: string; envName: string }; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(reveal.plaintext);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  const secret = reveal.type === "server";
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">“{reveal.name}” created <span className="font-normal text-muted">in {reveal.envName}</span></p>
          <p className="mt-0.5 text-xs text-muted">
            {secret
              ? "Copy this secret now — it won't be shown again."
              : "Your client key. You can also copy it later from the list."}
          </p>
        </div>
        <button type="button" onClick={onDismiss} className="text-xs font-medium text-muted hover:text-text">Dismiss</button>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <code className="min-w-0 flex-1 overflow-x-auto rounded-[var(--radius)] border border-border bg-surface px-3 py-2 font-mono text-xs">{reveal.plaintext}</code>
        <button type="button" onClick={copy} className="shrink-0 rounded-[var(--radius)] bg-primary px-3 py-2 text-xs font-semibold text-primary-contrast hover:bg-primary-hover">
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
    </div>
  );
}

function CreateKeyDialog({
  envs,
  onClose,
  onCreated,
  onError,
}: {
  envs: EnvOption[];
  onClose: () => void;
  onCreated: (name: string, type: SdkKeyType, plaintext: string, envName: string) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<SdkKeyType>("client");
  const [envId, setEnvId] = useState(envs[0]?.id ?? "");
  const [pending, startTransition] = useTransition();

  function submit() {
    const envName = envs.find((e) => e.id === envId)?.name ?? "";
    startTransition(async () => {
      const res = await createSdkKeyAction({ envId, type, name });
      if (!res.ok || !res.plaintext) { onError(res.error ?? "Failed to create key"); return; }
      onCreated(name.trim() || "key", type, res.plaintext, envName);
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="key-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="key-title" className="text-lg font-semibold">Create SDK key</h2>

        <div className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Web app, mobile, backend…" className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary" />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Environment</span>
            <select value={envId} onChange={(e) => setEnvId(e.target.value)} className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm font-medium">
              {envs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Type</span>
            <div className="grid gap-2">
              <TypeOption selected={type === "client"} onClick={() => setType("client")}
                title="Client key" desc="Public — for browsers, mobile & Flutter. Safe to embed." />
              <TypeOption selected={type === "server"} onClick={() => setType("server")}
                title="Server key" desc="Secret — for backends. Shown once, keep it private." />
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button type="button" disabled={pending || !name.trim()} onClick={submit} className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Creating…" : "Create key"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TypeOption({ selected, onClick, title, desc }: { selected: boolean; onClick: () => void; title: string; desc: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-[var(--radius)] border px-3 py-2.5 text-left transition-colors",
        selected ? "border-primary bg-primary/10" : "border-border hover:bg-surface-2",
      ].join(" ")}
    >
      <div className="text-sm font-medium">{title}</div>
      <div className="text-xs text-muted">{desc}</div>
    </button>
  );
}
