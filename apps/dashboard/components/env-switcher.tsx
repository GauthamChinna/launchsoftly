"use client";

import { useTransition } from "react";
import { setEnvAction } from "@/lib/env-action";

interface EnvOption {
  id: string;
  name: string;
  color?: string;
}

export function EnvSwitcher({ envs, currentId }: { envs: readonly EnvOption[]; currentId: string }) {
  const [pending, startTransition] = useTransition();
  const current = envs.find((e) => e.id === currentId) ?? envs[0];

  return (
    <label className="relative flex items-center gap-2" data-pending={pending}>
      <span
        aria-hidden
        className="size-2.5 shrink-0 rounded-full"
        style={{ background: current?.color }}
      />
      <select
        aria-label="Environment"
        value={currentId}
        disabled={pending}
        onChange={(e) => {
          const id = e.target.value;
          startTransition(() => void setEnvAction(id));
        }}
        className="cursor-pointer appearance-none rounded-[var(--radius)] border border-border bg-surface py-1.5 pl-2 pr-7 text-sm font-medium text-text transition-colors hover:bg-surface-2 focus-visible:border-primary disabled:opacity-60"
      >
        {envs.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <svg
        className="pointer-events-none absolute right-2 text-subtle"
        width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </label>
  );
}
