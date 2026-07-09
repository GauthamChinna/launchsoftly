"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteProjectAction, renameProjectAction } from "@/lib/server/project-actions";

interface Props {
  projectId: string;
  name: string;
  projectKey: string;
  /** Whether the org has more than one project — the last one can't be deleted. */
  canDelete: boolean;
}

export function ProjectSettings({ projectId, name, projectKey, canDelete }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [draftName, setDraftName] = useState(name);
  const dirty = draftName.trim() !== name && draftName.trim() !== "";

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Action failed");
      else {
        after?.();
        router.refresh();
      }
    });
  }

  function rename() {
    if (!dirty) return;
    run(() => renameProjectAction({ projectId, name: draftName.trim() }));
  }

  function remove() {
    const confirmed = window.prompt(
      `This permanently deletes the “${name}” project and all its flags, environments, segments and SDK keys. Type the project key “${projectKey}” to confirm.`,
    );
    if (confirmed === null) return;
    if (confirmed.trim() !== projectKey) {
      setError("The key you typed does not match — deletion cancelled.");
      return;
    }
    run(() => deleteProjectAction({ projectId }), () => router.push("/flags"));
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? (
        <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
      ) : null}

      {/* General */}
      <section className="rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow)]">
        <h2 className="text-sm font-semibold">General</h2>
        <p className="mt-1 text-sm text-muted">The project name is shown across the dashboard. The key is immutable.</p>
        <div className="mt-5 flex flex-col gap-4 sm:max-w-md">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") rename(); }}
              disabled={pending}
              className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Key <span className="ml-2 font-normal text-subtle">Immutable</span></span>
            <input
              value={projectKey}
              readOnly
              disabled
              className="rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2 font-mono text-[13px] text-muted outline-none"
            />
          </label>
          <div>
            <button
              type="button"
              onClick={rename}
              disabled={pending || !dirty}
              className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast shadow-sm hover:bg-primary-hover disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </section>

      {/* Danger zone */}
      <section className="rounded-xl border border-danger/40 bg-surface p-6 shadow-[var(--shadow)]">
        <h2 className="text-sm font-semibold text-danger">Danger zone</h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-md text-sm text-muted">
            Deleting a project removes all of its flags, environments, segments and SDK keys. This cannot be undone.
          </p>
          <button
            type="button"
            onClick={remove}
            disabled={pending || !canDelete}
            title={canDelete ? "Delete this project" : "An organization must keep at least one project"}
            className="shrink-0 rounded-[var(--radius)] border border-danger/50 px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
          >
            Delete project
          </button>
        </div>
      </section>
    </div>
  );
}
