"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { copyTargetingAction } from "@/lib/server/actions";

interface EnvOption { id: string; name: string }

/** "Copy targeting from another environment" into the current one. */
export function CopyTargetingControl({
  flagKey,
  currentEnvId,
  currentEnvName,
  otherEnvs,
}: {
  flagKey: string;
  currentEnvId: string;
  currentEnvName: string;
  otherEnvs: EnvOption[];
}) {
  const router = useRouter();
  const [fromEnvId, setFromEnvId] = useState(otherEnvs[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<"idle" | "applied" | "queued">("idle");
  const [error, setError] = useState<string | null>(null);

  if (otherEnvs.length === 0) return null;

  function copy() {
    setError(null);
    setStatus("idle");
    startTransition(async () => {
      const res = await copyTargetingAction({ flagKey, fromEnvId, toEnvId: currentEnvId });
      if (!res.ok) { setError(res.error ?? "Failed to copy"); return; }
      setStatus(res.applied === false ? "queued" : "applied");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2">
      <span className="text-xs text-muted">Copy targeting into {currentEnvName} from</span>
      <select
        value={fromEnvId}
        onChange={(e) => { setFromEnvId(e.target.value); setStatus("idle"); }}
        disabled={pending}
        className="rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium"
      >
        {otherEnvs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
      <button
        type="button"
        onClick={copy}
        disabled={pending}
        className="rounded-[var(--radius)] border border-border px-3 py-1 text-sm font-medium text-muted transition-colors hover:bg-surface disabled:opacity-60"
      >
        {pending ? "Copying…" : "Copy"}
      </button>
      {status === "applied" ? <span className="text-xs font-medium text-success">Copied ✓</span> : null}
      {status === "queued" ? <span className="text-xs font-medium text-warning">Submitted for review</span> : null}
      {error ? <span className="text-xs text-danger">{error}</span> : null}
      <span className="w-full text-[11px] text-subtle">Rules, targets & defaults are copied. On/off stays as set here.</span>
    </div>
  );
}
