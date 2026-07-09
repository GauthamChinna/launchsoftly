"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProposedChange } from "@launchsoftly/core";
import { cancelChangeAction, reviewChangeAction } from "@/lib/server/change-actions";

interface EnvMeta { id: string; name: string; requireApproval: boolean }
interface ChangeRow {
  id: string;
  flagKey: string;
  envId: string;
  status: "pending" | "scheduled" | "applied" | "rejected";
  change: ProposedChange;
  scheduledFor: string | null;
  description: string | null;
  requestedBy: string;
  requestedByUserId: string;
  requestedAt: string;
  reviewedBy: string | null;
  reviewNote: string | null;
}

export function ChangesManager({
  currentUserId,
  canReview,
  canManageEnv,
  envs,
  requests,
}: {
  currentUserId: string;
  canReview: boolean;
  canManageEnv: boolean;
  envs: EnvMeta[];
  requests: ChangeRow[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const envName = (id: string) => envs.find((e) => e.id === id)?.name ?? id;

  const pendingReqs = requests.filter((r) => r.status === "pending");
  const scheduledReqs = requests.filter((r) => r.status === "scheduled");
  const history = requests.filter((r) => r.status === "applied" || r.status === "rejected");

  function review(id: string, decision: "approve" | "reject") {
    setError(null);
    startTransition(async () => {
      const res = await reviewChangeAction({ id, decision });
      if (!res.ok) setError(res.error ?? "Failed"); else router.refresh();
    });
  }

  function cancel(id: string) {
    setError(null);
    startTransition(async () => {
      const res = await cancelChangeAction(id);
      if (!res.ok) setError(res.error ?? "Failed"); else router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
        <div className="border-b border-border px-5 py-3">
          <h2 className="text-sm font-semibold">Pending <span className="text-subtle">· {pendingReqs.length}</span></h2>
        </div>
        {pendingReqs.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">No pending change requests.</p>
        ) : (
          <ul>
            {pendingReqs.map((r) => {
              const isOwnRequest = r.requestedByUserId === currentUserId;
              return (
                <li key={r.id} className="border-b border-border px-5 py-4 last:border-b-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <code className="font-mono">{r.flagKey}</code>
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase text-subtle">{envName(r.envId)}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted">{summarize(r.change)}</p>
                      {r.scheduledFor ? <p className="mt-0.5 text-xs font-medium text-warning">⏱ scheduled for {fmt(r.scheduledFor)}</p> : null}
                      {r.description ? <p className="mt-0.5 text-xs text-subtle">“{r.description}”</p> : null}
                      <p className="mt-1 text-xs text-subtle">by {r.requestedBy} · {fmt(r.requestedAt)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!canReview ? (
                        isOwnRequest ? (
                          <button type="button" disabled={pending} onClick={() => cancel(r.id)} className="rounded-[var(--radius)] border border-border px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 disabled:opacity-60">Cancel</button>
                        ) : (
                          <span className="text-xs text-subtle">awaiting review</span>
                        )
                      ) : isOwnRequest ? (
                        <>
                          <span className="text-xs text-warning" title="Separation of duties">you can’t review your own</span>
                          <button type="button" disabled={pending} onClick={() => cancel(r.id)} className="rounded-[var(--radius)] border border-border px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 disabled:opacity-60">Cancel</button>
                        </>
                      ) : (
                        <>
                          <button type="button" disabled={pending} onClick={() => review(r.id, "reject")} className="rounded-[var(--radius)] border border-border px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 disabled:opacity-60">Reject</button>
                          <button type="button" disabled={pending} onClick={() => review(r.id, "approve")} className="rounded-[var(--radius)] bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">Approve</button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {scheduledReqs.length > 0 ? (
        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">Scheduled <span className="text-subtle">· {scheduledReqs.length}</span></h2></div>
          <ul>
            {scheduledReqs.map((r) => {
              const canCancel = canReview || r.requestedByUserId === currentUserId;
              return (
                <li key={r.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-3.5 last:border-b-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <code className="font-mono">{r.flagKey}</code>
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase text-subtle">{envName(r.envId)}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted">{summarize(r.change)}</p>
                    {r.scheduledFor ? <p className="mt-0.5 text-xs font-medium text-warning">⏱ applies {fmt(r.scheduledFor)}</p> : null}
                    <p className="mt-1 text-xs text-subtle">by {r.requestedBy}{r.reviewedBy ? `, approved by ${r.reviewedBy}` : ""}</p>
                  </div>
                  {canCancel ? (
                    <button type="button" disabled={pending} onClick={() => cancel(r.id)} className="shrink-0 rounded-[var(--radius)] border border-border px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 disabled:opacity-60">Cancel</button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {history.length > 0 ? (
        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">History</h2></div>
          <ul>
            {history.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-3 last:border-b-0">
                <div className="min-w-0 text-sm">
                  <code className="font-mono">{r.flagKey}</code>
                  <span className="ml-2 text-muted">{summarize(r.change)}</span>
                  <span className="ml-2 text-xs text-subtle">· {envName(r.envId)} · by {r.requestedBy}{r.reviewedBy ? `, reviewed by ${r.reviewedBy}` : ""}</span>
                </div>
                <StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canManageEnv ? (
        <p className="text-xs text-subtle">
          Which environments require approval is configured on the{" "}
          <Link href="/environments" className="font-medium text-primary hover:underline">Environments</Link> page.
        </p>
      ) : null}
    </div>
  );
}

function summarize(change: ProposedChange): string {
  if (change.type === "toggle") return `Turn flag ${change.on ? "ON" : "OFF"}`;
  return `Update targeting (${change.rules.length} rule${change.rules.length === 1 ? "" : "s"})`;
}

function StatusBadge({ status }: { status: "applied" | "rejected" | "pending" | "scheduled" }) {
  const map = {
    applied: "bg-success-bg text-success",
    rejected: "bg-danger-bg text-danger",
    pending: "bg-surface-2 text-muted",
    scheduled: "bg-[var(--warning)]/15 text-warning",
  } as const;
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${map[status]}`}>{status}</span>;
}

function fmt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
