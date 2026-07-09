"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createProjectAction, setProjectAction } from "@/lib/server/project-actions";

interface ProjectSummary { id: string; name: string; key: string }
const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export function ProjectSwitcher({
  projects,
  currentId,
  canCreate,
}: {
  projects: ProjectSummary[];
  currentId: string;
  canCreate: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <div className="mx-3 mb-2">
      <div className="flex items-center gap-2 rounded-[var(--radius)] border border-border bg-surface-2 px-2.5 py-1.5">
        <svg className="shrink-0 text-subtle" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
        <select
          aria-label="Project"
          value={currentId}
          disabled={pending || projects.length === 0}
          onChange={(e) => { const id = e.target.value; startTransition(() => void setProjectAction(id)); }}
          className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent text-sm font-medium text-text outline-none disabled:opacity-60"
        >
          {projects.length === 0 ? <option value="">No projects</option> : null}
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {canCreate ? (
          <button type="button" aria-label="New project" title="New project" onClick={() => setDialogOpen(true)} className="grid size-5 shrink-0 place-items-center rounded text-subtle hover:bg-surface hover:text-text">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        ) : null}
      </div>
      {dialogOpen ? <CreateProjectDialog onClose={() => setDialogOpen(false)} /> : null}
    </div>
  );
}

function CreateProjectDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const autoKey = touched ? key : slugify(name);

  function submit() {
    setError(null);
    if (!name.trim()) return setError("Name is required");
    if (!KEY_RE.test(autoKey)) return setError("Key must be lowercase letters, numbers, - _ .");
    startTransition(async () => {
      const res = await createProjectAction({ key: autoKey, name });
      if (!res.ok) return setError(res.error ?? "Failed to create project");
      onClose();
      router.push("/flags");
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="proj-title" className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]">
        <h2 id="proj-title" className="text-lg font-semibold">Create project</h2>
        <p className="mt-1 text-sm text-muted">A project has its own flags, segments, and environments.</p>
        <div className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mobile app" className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Key <span className="ml-2 font-normal text-subtle">Immutable.</span></span>
            <input value={autoKey} onChange={(e) => { setTouched(true); setKey(e.target.value); }} placeholder="mobile-app" className="rounded-[var(--radius)] border border-border bg-surface px-3 py-2 font-mono text-[13px] outline-none focus:border-primary" />
          </label>
          {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">Cancel</button>
          <button type="button" onClick={submit} disabled={pending} className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60">
            {pending ? "Creating…" : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9-_.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}
