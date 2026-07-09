import Link from "next/link";
import { notFound } from "next/navigation";
import { assessStaleness, getFlagInsights, listSegments } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { pageContext } from "@/lib/server/context";
import { getFlagRow } from "@/lib/server/queries";
import { FlagSwitch } from "@/components/flag-switch";
import { TargetingEditor } from "@/components/targeting-editor";
import { ScheduleChangeButton } from "@/components/schedule-change-dialog";
import { FlagInsightsPanel } from "@/components/flag-insights";
import { ArchiveButton } from "@/components/archive-button";
import { CopyTargetingControl } from "@/components/copy-targeting-control";
import { TagEditor } from "@/components/tag-editor";

export const dynamic = "force-dynamic";

export default async function FlagDetailPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { principal, projectId, env, envs } = await pageContext();
  const row = await getFlagRow(env.id, key);
  if (!row) notFound();

  const { flag, config } = row;
  const canManage = principal.role !== "reader";
  const segments = await listSegments(getServices().deps, principal, projectId);
  const insights = await getFlagInsights(getServices().deps, principal, env.id, flag.key);
  const stale = assessStaleness(flag, insights, new Date());

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex items-center justify-between">
          <Link href="/flags" className="text-sm text-muted hover:text-text">← All flags</Link>
          {canManage ? <ArchiveButton flagKey={flag.key} archived={!!flag.archivedAt} /> : null}
        </div>
        <div className="mt-2 flex items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
              {flag.name}
              {flag.archivedAt ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-subtle">archived</span> : null}
            </h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-subtle">
              <code className="font-mono">{flag.key}</code>
              <span aria-hidden>·</span>
              <span className="capitalize">{flag.kind}</span>
            </div>
            {flag.description ? <p className="mt-2 max-w-xl text-sm text-muted">{flag.description}</p> : null}
            <div className="mt-2">
              <TagEditor flagKey={flag.key} initialTags={flag.tags} canManage={canManage} />
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-subtle">{env.name}</span>
            {config ? <FlagSwitch envId={env.id} flagKey={flag.key} initialOn={config.on} /> : <span className="text-sm text-danger">no config</span>}
            {config && canManage ? <ScheduleChangeButton envId={env.id} flagKey={flag.key} /> : null}
          </div>
        </div>
      </div>

      {stale.stale && !flag.archivedAt ? (
        <div className="rounded-xl border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-4 py-3">
          <p className="text-sm font-medium text-warning">This flag looks stale — a cleanup candidate.</p>
          <ul className="mt-1 list-inside list-disc text-xs text-muted">
            {stale.reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      ) : null}

      <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
        <h2 className="text-sm font-semibold">Variations</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {flag.variations.map((v, i) => (
            <li key={i} className="flex items-center gap-3 rounded-[var(--radius)] border border-border bg-surface-2 px-3 py-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-surface text-xs font-semibold text-muted">{i}</span>
              <div className="min-w-0">
                <div className="text-sm font-medium">{v.name ?? `Variation ${i}`}</div>
                <code className="text-xs text-subtle">{JSON.stringify(v.value)}</code>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <FlagInsightsPanel
        envName={env.name}
        variations={flag.variations.map((v, i) => ({ index: i, label: v.name ?? `Variation ${i}` }))}
        insights={insights}
      />

      {config ? (
        <div className="flex flex-col gap-3">
          {canManage ? (
            <CopyTargetingControl
              flagKey={flag.key}
              currentEnvId={env.id}
              currentEnvName={env.name}
              otherEnvs={envs.filter((e) => e.id !== env.id).map((e) => ({ id: e.id, name: e.name }))}
            />
          ) : null}
          <TargetingEditor
            envId={env.id}
            flagKey={flag.key}
            variations={flag.variations}
            initialRules={config.rules}
            initialFallthrough={config.fallthrough}
            initialOffVariation={config.offVariation}
            segments={segments.map((s) => ({ key: s.key, name: s.name }))}
          />
        </div>
      ) : null}
    </div>
  );
}
