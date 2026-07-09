"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FlagKind } from "@launchsoftly/types";
import { createFlagAction } from "@/lib/server/actions";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export function CreateFlagButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast shadow-sm transition-colors hover:bg-primary-hover"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        New flag
      </button>
      {open ? <CreateFlagDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CreateFlagDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [kind, setKind] = useState<FlagKind>("boolean");
  const [jsonValue, setJsonValue] = useState('{\n  "enabled": true\n}');
  const [tagsText, setTagsText] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const autoKey = key || slugify(name);
  const keyValid = KEY_RE.test(autoKey);

  function submit() {
    setError(null);
    if (!name.trim()) return setError("Name is required");
    if (!keyValid) return setError("Key must be lowercase letters, numbers, - _ .");
    let parsedJson: unknown;
    if (kind === "json") {
      try {
        parsedJson = JSON.parse(jsonValue);
      } catch {
        return setError("The JSON value isn't valid JSON.");
      }
    }
    const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
    startTransition(async () => {
      const res = await createFlagAction({ name, key: autoKey, kind, ...(tags.length ? { tags } : {}), ...(kind === "json" ? { jsonValue: parsedJson } : {}) });
      if (!res.ok) return setError(res.error ?? "Failed to create flag");
      onClose();
      router.refresh();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-flag-title"
        className="w-full max-w-md rounded-xl border border-border bg-overlay p-6 shadow-[var(--shadow-lg)]"
      >
        <h2 id="create-flag-title" className="text-lg font-semibold">Create feature flag</h2>
        <p className="mt-1 text-sm text-muted">It starts <strong>off</strong> in every environment.</p>

        <div className="mt-5 flex flex-col gap-4">
          <Field label="Name">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New checkout flow"
              className="input"
            />
          </Field>

          <Field label="Key" hint="Used by SDKs. Immutable.">
            <input
              value={keyTouched ? key : autoKey}
              onChange={(e) => { setKeyTouched(true); setKey(e.target.value); }}
              placeholder="new-checkout-flow"
              className="input font-mono text-[13px]"
            />
          </Field>

          <Field label="Type">
            <div className="flex gap-2">
              {(["boolean", "string", "json"] as FlagKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={[
                    "flex-1 rounded-[var(--radius)] border px-3 py-2 text-sm font-medium capitalize transition-colors",
                    kind === k ? "border-primary bg-primary/10 text-text" : "border-border text-muted hover:bg-surface-2",
                  ].join(" ")}
                >
                  {k}
                </button>
              ))}
            </div>
          </Field>

          {kind === "json" ? (
            <Field label="JSON value" hint="Served when the flag is on; off serves {}.">
              <textarea
                value={jsonValue}
                onChange={(e) => setJsonValue(e.target.value)}
                rows={6}
                spellCheck={false}
                placeholder={'{ "color": "blue", "limit": 10 }'}
                className="input font-mono text-[13px]"
              />
            </Field>
          ) : null}

          <Field label="Tags" hint="optional, comma-separated">
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="growth, checkout"
              className="input"
            />
          </Field>

          {error ? <p className="rounded-[var(--radius)] bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p> : null}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-[var(--radius)] px-3.5 py-2 text-sm font-medium text-muted hover:bg-surface-2">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={pending}
            className="rounded-[var(--radius)] bg-primary px-3.5 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary-hover disabled:opacity-60"
          >
            {pending ? "Creating…" : "Create flag"}
          </button>
        </div>
      </div>

      <style jsx>{`
        .input {
          width: 100%;
          border-radius: var(--radius);
          border: 1px solid var(--border);
          background: var(--surface);
          padding: 0.5rem 0.75rem;
          font-size: 14px;
          color: var(--text);
          outline: none;
        }
        .input:focus {
          border-color: var(--primary);
        }
      `}</style>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">
        {label}
        {hint ? <span className="ml-2 font-normal text-subtle">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9-_.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}
