"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveFlagAction } from "@/lib/server/actions";

export function ArchiveButton({
  flagKey,
  archived,
  variant = "link",
}: {
  flagKey: string;
  archived: boolean;
  variant?: "link" | "button";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    if (!archived && !confirm(`Archive “${flagKey}”? It stays served to SDKs but is hidden from the active list.`)) return;
    startTransition(async () => {
      const res = await archiveFlagAction({ flagKey, archive: !archived });
      if (res.ok) router.refresh();
    });
  }

  const label = pending ? "…" : archived ? "Restore" : "Archive";
  if (variant === "button") {
    return (
      <button type="button" onClick={toggle} disabled={pending} className="rounded-[var(--radius)] border border-border px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-surface-2 disabled:opacity-60">
        {label}
      </button>
    );
  }
  return (
    <button type="button" onClick={toggle} disabled={pending} className="text-xs font-medium text-muted hover:text-text disabled:opacity-60">
      {label}
    </button>
  );
}
