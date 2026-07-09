"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { firebaseAuth } from "@/lib/firebase-client";

export function SignOutButton({ email }: { email: string | undefined }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  async function signOut() {
    try {
      await firebaseAuth().signOut();
    } catch {
      // ignore — clearing the server cookie below is what matters
    }
    await fetch("/api/session", { method: "DELETE" });
    startTransition(() => {
      router.replace("/login");
      router.refresh();
    });
  }

  const initial = (email?.[0] ?? "?").toUpperCase();

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        className="grid size-9 place-items-center rounded-full border border-border bg-surface-2 text-sm font-semibold text-text transition-colors hover:bg-surface"
      >
        {initial}
      </button>
      {open ? (
        <div className="absolute right-0 top-11 z-20 w-52 rounded-[var(--radius)] border border-border bg-overlay p-1 shadow-[var(--shadow-lg)]">
          {email ? <div className="truncate px-3 py-2 text-xs text-subtle">{email}</div> : null}
          <button
            type="button"
            onClick={signOut}
            disabled={pending}
            className="w-full rounded-md px-3 py-2 text-left text-sm font-medium text-danger transition-colors hover:bg-danger-bg disabled:opacity-60"
          >
            {pending ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
