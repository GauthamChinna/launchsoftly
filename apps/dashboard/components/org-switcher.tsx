"use client";

import { useTransition } from "react";
import { setOrgAction } from "@/lib/org-action";

interface OrgSummary {
  id: string;
  name: string;
  role: string;
}

export function OrgSwitcher({ orgs, currentId }: { orgs: OrgSummary[]; currentId: string }) {
  const [pending, startTransition] = useTransition();
  const current = orgs.find((o) => o.id === currentId) ?? orgs[0];

  // Single org — show it as a static chip, no dropdown.
  if (orgs.length <= 1) {
    return (
      <div className="mx-3 mb-2 flex items-center gap-2 rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2">
        <OrgGlyph name={current?.name ?? ""} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{current?.name}</div>
          <div className="text-[11px] capitalize text-subtle">{current?.role}</div>
        </div>
      </div>
    );
  }

  return (
    <label className="relative mx-3 mb-2 flex items-center gap-2 rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2 hover:bg-surface" data-pending={pending}>
      <OrgGlyph name={current?.name ?? ""} />
      <select
        aria-label="Organization"
        value={currentId}
        disabled={pending}
        onChange={(e) => { const id = e.target.value; startTransition(() => void setOrgAction(id)); }}
        className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent text-sm font-medium text-text outline-none disabled:opacity-60"
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
      <svg className="pointer-events-none text-subtle" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </label>
  );
}

function OrgGlyph({ name }: { name: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/15 text-xs font-semibold text-primary">
      {(name[0] ?? "?").toUpperCase()}
    </span>
  );
}
