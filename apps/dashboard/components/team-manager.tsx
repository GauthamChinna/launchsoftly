"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Role } from "@launchsoftly/types";
import {
  changeRoleAction,
  inviteMemberAction,
  removeMemberAction,
  revokeInviteAction,
} from "@/lib/server/member-actions";
import { assignProjectsAction } from "@/lib/server/project-actions";

interface ProjectSummary { id: string; name: string }
interface Member { userId: string; email: string; role: Role; projectIds: string[] }
interface Invite { id: string; email: string; role: Role }

const ASSIGNABLE: Role[] = ["admin", "writer", "reader"];

export function TeamManager({
  currentUserId,
  canManage,
  projects,
  members,
  invitations,
}: {
  currentUserId: string;
  canManage: boolean;
  projects: ProjectSummary[];
  members: Member[];
  invitations: Invite[];
}) {
  const router = useRouter();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Action failed");
      else router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}

      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-sm font-semibold">Members <span className="text-subtle">· {members.length}</span></h2>
          {canManage ? (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-primary px-3 py-1.5 text-sm font-semibold text-primary-contrast hover:bg-primary-hover"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              Invite
            </button>
          ) : null}
        </div>

        <ul>
          {members.map((m) => {
            const isSelf = m.userId === currentUserId;
            const isOwner = m.role === "owner";
            const editable = canManage && !isSelf && !isOwner;
            const restricted = m.role === "writer" || m.role === "reader";
            return (
              <li key={m.userId} className="flex flex-col gap-2 border-b border-border px-5 py-3.5 last:border-b-0">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold text-muted">
                      {(m.email[0] ?? "?").toUpperCase()}
                    </span>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{m.email}</span>
                      {isSelf ? <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium uppercase text-subtle">you</span> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {editable ? (
                      <select
                        aria-label={`Role for ${m.email}`}
                        defaultValue={m.role}
                        disabled={pending}
                        onChange={(e) => run(() => changeRoleAction({ userId: m.userId, role: e.target.value as Role }))}
                        className="rounded-[var(--radius)] border border-border bg-surface px-2 py-1 text-sm font-medium capitalize"
                      >
                        {ASSIGNABLE.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    ) : (
                      <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold capitalize text-muted">{m.role}</span>
                    )}
                    {editable ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => run(() => removeMemberAction(m.userId))}
                        aria-label={`Remove ${m.email}`}
                        className="rounded-md p-1.5 text-subtle transition-colors hover:bg-danger-bg hover:text-danger"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="pl-11">
                  {!restricted ? (
                    <span className="text-xs text-subtle">Access to all projects</span>
                  ) : canManage ? (
                    <ProjectAssign member={m} projects={projects} pending={pending} onSave={(ids) => run(() => assignProjectsAction({ userId: m.userId, projectIds: ids }))} />
                  ) : (
                    <span className="text-xs text-subtle">{m.projectIds.length} project{m.projectIds.length === 1 ? "" : "s"} assigned</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {invitations.length > 0 ? (
        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          <div className="border-b border-border px-5 py-3">
            <h2 className="text-sm font-semibold">Pending invitations <span className="text-subtle">· {invitations.length}</span></h2>
          </div>
          <ul>
            {invitations.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-3 last:border-b-0">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted">{inv.email}</span>
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium capitalize text-subtle">{inv.role}</span>
                </div>
                {canManage ? (
                  <button type="button" disabled={pending} onClick={() => run(() => revokeInviteAction(inv.id))} className="text-xs font-medium text-danger hover:underline">
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {inviteOpen ? (
        <InviteDialog
          onClose={() => setInviteOpen(false)}
          onInvite={(email, role) => run(() => inviteMemberAction({ email, role }))}
          pending={pending}
        />
      ) : null}
    </div>
  );
}

function ProjectAssign({
  member,
  projects,
  pending,
  onSave,
}: {
  member: Member;
  projects: ProjectSummary[];
  pending: boolean;
  onSave: (projectIds: string[]) => void;
}) {
  const selected = new Set(member.projectIds);
  if (projects.length === 0) {
    return <span className="text-xs text-subtle">No projects yet</span>;
  }
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onSave([...next]);
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-subtle">Projects:</span>
      {projects.map((p) => {
        const on = selected.has(p.id);
        return (
          <button
            key={p.id}
            type="button"
            disabled={pending}
            onClick={() => toggle(p.id)}
            className={[
              "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-60",
              on ? "border-primary bg-primary/10 text-text" : "border-border text-subtle hover:bg-surface-2",
            ].join(" ")}
          >
            {on ? "✓ " : ""}{p.name}
          </button>
        );
      })}
    </div>
  );
}

function InviteDialog({
  onClose,
  onInvite,
  pending,
}: {
  onClose: () => void;
  onInvite: (email: string, role: Role) => void;
  pending: boolean;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("writer");

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="invite-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="invite-title" className="text-lg font-semibold">Invite a teammate</h2>
        <p className="mt-1 text-sm text-muted">They join this org the next time they sign in with this email.</p>

        <div className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Email</span>
            <input
              autoFocus
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm font-medium capitalize">
              {ASSIGNABLE.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button
            type="button"
            disabled={pending || !email}
            onClick={() => { onInvite(email, role); onClose(); }}
            className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60"
          >
            Send invite
          </button>
        </div>
      </div>
    </div>
  );
}
