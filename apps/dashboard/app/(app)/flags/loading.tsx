export default function Loading() {
  return (
    <div>
      <div className="mb-6 flex items-end justify-between">
        <div>
          <div className="h-6 w-40 animate-pulse rounded bg-surface-2" />
          <div className="mt-2 h-4 w-28 animate-pulse rounded bg-surface-2" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded-[var(--radius)] bg-surface-2" />
      </div>
      <ul className="overflow-hidden rounded-xl border border-border bg-surface">
        {Array.from({ length: 4 }).map((_, i) => (
          <li key={i} className="flex items-center justify-between border-b border-border px-5 py-4 last:border-b-0">
            <div>
              <div className="h-4 w-48 animate-pulse rounded bg-surface-2" />
              <div className="mt-2 h-3 w-32 animate-pulse rounded bg-surface-2" />
            </div>
            <div className="h-6 w-16 animate-pulse rounded-full bg-surface-2" />
          </li>
        ))}
      </ul>
    </div>
  );
}
