"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { AuditEntry } from "@/lib/server/queries";

/** Human sentence fragment per action: "<actor> <label> <targetId>". */
const ACTION_LABELS: Record<string, string> = {
  "flag.create": "created flag",
  "flag.toggle": "toggled flag",
  "flag.setTargeting": "updated targeting on",
  "flag.setTags": "updated tags on",
  "flag.archive": "archived flag",
  "flag.unarchive": "restored flag",
  "segment.create": "created segment",
  "segment.update": "updated segment",
  "segment.delete": "deleted segment",
  "member.invite": "invited",
  "member.join": "joined the org",
  "member.changeRole": "changed the role of",
  "member.remove": "removed member",
  "member.revokeInvite": "revoked the invitation for",
  "member.assignProjects": "updated project access for",
  "environment.create": "created environment",
  "environment.rename": "renamed environment",
  "environment.remove": "deleted environment",
  "env.setApproval": "changed approval on",
  "project.create": "created project",
  "project.rename": "renamed project",
  "project.delete": "deleted project",
  "sdkkey.create": "created SDK key",
  "sdkkey.revoke": "revoked SDK key",
  "changeRequest.create": "requested a change to",
  "changeRequest.schedule": "scheduled a change to",
  "changeRequest.approve": "approved a change to",
  "changeRequest.reject": "rejected a change to",
  "changeRequest.applyScheduled": "applied a scheduled change to",
  "changeRequest.cancel": "cancelled a change request for",
};

/** Category metadata (dot color + label) in display order. */
const CATEGORIES: { key: string; label: string; dot: string }[] = [
  { key: "flag", label: "Flags", dot: "bg-primary" },
  { key: "changeRequest", label: "Changes", dot: "bg-info" },
  { key: "segment", label: "Segments", dot: "bg-success" },
  { key: "environment", label: "Environments", dot: "bg-info" },
  { key: "project", label: "Projects", dot: "bg-danger" },
  { key: "member", label: "Team", dot: "bg-warning" },
  { key: "sdkKey", label: "SDK keys", dot: "bg-subtle" },
];
const DOT_BY_CATEGORY = new Map(CATEGORIES.map((c) => [c.key, c.dot]));

export function AuditLogView({ entries }: { entries: AuditEntry[] }) {
  const [categories, setCategories] = useState<Set<string>>(new Set());
  const [actor, setActor] = useState<string>("all");

  // Categories/actors actually present, so filters only offer real options.
  const presentCategories = useMemo(
    () => CATEGORIES.filter((c) => entries.some((e) => e.targetType === c.key)),
    [entries],
  );
  const actors = useMemo(
    () => [...new Set(entries.map((e) => e.actorLabel))].sort((a, b) => a.localeCompare(b)),
    [entries],
  );

  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          (categories.size === 0 || categories.has(e.targetType)) &&
          (actor === "all" || e.actorLabel === actor),
      ),
    [entries, categories, actor],
  );

  function toggleCategory(key: string) {
    setCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div>
      {/* Filter bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Chip active={categories.size === 0} onClick={() => setCategories(new Set())}>
          All
        </Chip>
        {presentCategories.map((c) => (
          <Chip key={c.key} active={categories.has(c.key)} onClick={() => toggleCategory(c.key)}>
            <span className={`size-2 rounded-full ${c.dot}`} aria-hidden />
            {c.label}
          </Chip>
        ))}

        {actors.length > 1 ? (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted">
            Actor
            <select
              value={actor}
              onChange={(e) => setActor(e.target.value)}
              className="rounded-[var(--radius)] border border-border bg-surface px-2 py-1.5 text-sm text-text outline-none focus:border-primary"
            >
              <option value="all">Everyone</option>
              {actors.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface px-6 py-12 text-center text-sm text-muted">
          No activity matches these filters.
        </div>
      ) : (
        <ol className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow)]">
          {filtered.map((e, i) => (
            <li key={i} className="flex items-start gap-3 border-b border-border px-5 py-3.5 last:border-b-0">
              <span
                className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT_BY_CATEGORY.get(e.targetType) ?? "bg-subtle"}`}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-relaxed">
                  <span className="font-medium">{e.actorLabel}</span>{" "}
                  <span className="text-muted">{ACTION_LABELS[e.action] ?? e.action}</span>{" "}
                  <code className="font-mono text-[13px] text-text">{e.targetId}</code>
                </p>
                {describeChange(e) ? <div className="mt-1">{describeChange(e)}</div> : null}
                <time className="text-xs text-subtle" dateTime={e.at}>
                  {formatTime(e.at)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/10 text-text"
          : "border-border bg-surface text-muted hover:bg-surface-2 hover:text-text",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

/** Secondary "what changed" line — before → after, badges, tag chips. */
function describeChange(e: AuditEntry): ReactNode {
  const after = e.after;

  if (e.action === "flag.toggle" && hasBool(after, "on")) {
    return <Badge tone={after.on ? "success" : "subtle"}>{after.on ? "ON" : "OFF"}</Badge>;
  }

  if (e.action === "env.setApproval" && hasBool(after, "requireApproval")) {
    return (
      <Badge tone={after.requireApproval ? "warning" : "subtle"}>
        {after.requireApproval ? "Approval required" : "Approval not required"}
      </Badge>
    );
  }

  const tags = readArray(after, "tags");
  if (e.action === "flag.setTags" && tags) {
    if (tags.length === 0) return <span className="text-xs text-subtle">All tags removed</span>;
    return (
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t, i) => (
          <span key={i} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
            {String(t)}
          </span>
        ))}
      </div>
    );
  }

  const beforeName = readString(e.before, "name");
  const afterName = readString(e.after, "name");
  if (beforeName !== undefined && afterName !== undefined) {
    return <Diff from={beforeName} to={afterName} />;
  }

  const beforeRole = readString(e.before, "role");
  const afterRole = readString(e.after, "role");
  if (beforeRole !== undefined && afterRole !== undefined) {
    return <Diff from={beforeRole} to={afterRole} />;
  }

  return null;
}

function Diff({ from, to }: { from: string; to: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted">
      <span className="rounded bg-surface-2 px-1.5 py-0.5 line-through decoration-subtle">{from}</span>
      <span aria-hidden className="text-subtle">
        →
      </span>
      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-medium text-text">{to}</span>
    </p>
  );
}

function Badge({ tone, children }: { tone: "success" | "subtle" | "warning"; children: ReactNode }) {
  const cls =
    tone === "success"
      ? "bg-success-bg text-success"
      : tone === "warning"
        ? "bg-warning-bg text-warning"
        : "bg-surface-2 text-subtle";
  return <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>;
}

// --- guards ---------------------------------------------------------------

function readString(o: unknown, key: string): string | undefined {
  if (typeof o === "object" && o !== null && key in o) {
    const v = (o as Record<string, unknown>)[key];
    if (typeof v === "string") return v;
  }
  return undefined;
}
function hasBool(o: unknown, key: string): o is Record<string, boolean> {
  return typeof o === "object" && o !== null && key in o && typeof (o as Record<string, unknown>)[key] === "boolean";
}
function readArray(o: unknown, key: string): unknown[] | undefined {
  if (typeof o === "object" && o !== null && key in o) {
    const v = (o as Record<string, unknown>)[key];
    if (Array.isArray(v)) return v;
  }
  return undefined;
}
function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
