"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setFlagTagsAction } from "@/lib/server/actions";

export function TagEditor({
  flagKey,
  initialTags,
  canManage,
}: {
  flagKey: string;
  initialTags: string[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [tags, setTags] = useState(initialTags);
  const [input, setInput] = useState("");
  const [pending, startTransition] = useTransition();

  function save(next: string[]) {
    setTags(next);
    startTransition(async () => {
      const res = await setFlagTagsAction({ flagKey, tags: next });
      if (res.ok) router.refresh();
      else setTags(initialTags); // rollback
    });
  }
  function add(raw: string) {
    const t = raw.trim().toLowerCase();
    if (!t || tags.includes(t)) { setInput(""); return; }
    save([...tags, t]);
    setInput("");
  }

  if (!canManage && tags.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary">
          {t}
          {canManage ? (
            <button type="button" onClick={() => save(tags.filter((x) => x !== t))} disabled={pending} aria-label={`Remove tag ${t}`} className="grid size-4 place-items-center rounded-full hover:bg-primary/20">
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          ) : null}
        </span>
      ))}
      {canManage ? (
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(input); } }}
          onBlur={() => add(input)}
          disabled={pending}
          placeholder={tags.length ? "add tag…" : "add a tag…"}
          className="w-24 rounded-full border border-dashed border-border bg-transparent px-2.5 py-0.5 text-xs outline-none focus:border-primary"
        />
      ) : null}
    </div>
  );
}
