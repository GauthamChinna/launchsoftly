"use client";

import { useState, useTransition } from "react";
import { toggleFlagAction } from "@/lib/server/actions";

export function FlagSwitch({
  envId,
  flagKey,
  initialOn,
  disabled,
}: {
  envId: string;
  flagKey: string;
  initialOn: boolean;
  disabled?: boolean;
}) {
  const [on, setOn] = useState(initialOn);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);

  function toggle() {
    const next = !on;
    setOn(next); // optimistic
    setError(null);
    setQueued(false);
    startTransition(async () => {
      const res = await toggleFlagAction({ envId, flagKey, on: next });
      if (!res.ok) {
        setOn(!next); // rollback
        setError(res.error ?? "Failed");
      } else if (res.applied === false) {
        // Approval-gated env — the change is queued, not applied.
        setOn(!next); // revert to real state
        setQueued(true);
      }
    });
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Toggle ${flagKey}`}
        disabled={disabled || pending}
        onClick={toggle}
        className={[
          "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]",
          on ? "bg-primary" : "bg-border-strong",
          pending ? "opacity-70" : "",
          disabled ? "cursor-not-allowed opacity-50" : "",
        ].join(" ")}
      >
        <span
          className={[
            "inline-block size-5 transform rounded-full bg-white shadow transition-transform duration-200",
            on ? "translate-x-[22px]" : "translate-x-0.5",
          ].join(" ")}
        />
      </button>
      <span className={["text-xs font-semibold tabular-nums", on ? "text-success" : "text-subtle"].join(" ")}>
        {on ? "ON" : "OFF"}
      </span>
      {queued ? <span className="text-xs font-medium text-warning">submitted for review</span> : null}
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </span>
  );
}
