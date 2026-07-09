import "server-only";
import type { Flag, FlagConfig } from "@launchsoftly/types";
import { applyDueScheduledChanges, assessStaleness, listInsights, type AuditEvent, type Staleness } from "@launchsoftly/core";
import { getServices } from "./services.js";
import { requireSession } from "./session.js";

/**
 * Lazily applies any scheduled changes whose time has arrived for the current
 * org. Called on flag/change page loads; in production a cron would also call
 * the equivalent so changes fire even with no one browsing.
 */
export async function sweepDueChanges(): Promise<void> {
  const { principal } = await requireSession();
  const { deps } = getServices();
  await applyDueScheduledChanges(deps, principal.orgId);
}

export interface FlagRow {
  flag: Flag;
  config: FlagConfig | null;
  stale: Staleness;
}

/** Flags for the current tenant's project, joined with config + staleness in the chosen env. */
export async function listFlagRows(envId: string): Promise<FlagRow[]> {
  const { principal, projectId } = await requireSession();
  const { deps } = getServices();
  const flags = await deps.flags.listFlags(principal.orgId, projectId);
  const insights = await listInsights(deps, principal, envId);
  const insightsByKey = new Map(insights.map((i) => [i.flagKey, i]));
  const now = new Date();

  const rows = await Promise.all(
    flags.map(async (flag) => ({
      flag,
      config: await deps.flags.getConfig(principal.orgId, envId, flag.key),
      stale: assessStaleness(flag, insightsByKey.get(flag.key) ?? null, now),
    })),
  );
  return rows.sort((a, b) => a.flag.name.localeCompare(b.flag.name));
}

export interface VariationSlice {
  label: string;
  count: number;
  /** The flag variation's index, or null for the "default" (error) bucket. */
  index: number | null;
}

export interface InsightRow {
  flagKey: string;
  flagName: string;
  archived: boolean;
  total: number;
  lastEvaluatedAt: string;
  /** Serve counts split by variation, in the flag's variation order (default last). */
  variations: VariationSlice[];
}

/** A readable label for a flag variation: its name, else its value, else the index. */
function variationLabel(flag: Flag | undefined, index: number): string {
  const v = flag?.variations[index];
  if (v?.name) return v.name;
  if (v && (typeof v.value === "boolean" || typeof v.value === "string" || typeof v.value === "number")) {
    return String(v.value);
  }
  return `Variation ${index}`;
}

/** Builds the per-variation split for one flag from its recorded byVariation counts. */
function variationSlices(flag: Flag | undefined, byVariation: Record<string, number>): VariationSlice[] {
  const slices: VariationSlice[] = [];
  // Known variations, in declared order, even if a count is zero (for a stable legend).
  const varCount = flag?.variations.length ?? 0;
  const seen = new Set<string>();
  for (let i = 0; i < varCount; i++) {
    const key = String(i);
    seen.add(key);
    slices.push({ label: variationLabel(flag, i), count: byVariation[key] ?? 0, index: i });
  }
  // Any recorded indices the flag no longer declares (e.g. variations were removed).
  for (const [key, count] of Object.entries(byVariation)) {
    if (key === "default" || seen.has(key)) continue;
    const i = Number(key);
    slices.push({ label: variationLabel(flag, i), count, index: Number.isNaN(i) ? null : i });
  }
  // The "default" (error/fallback) bucket last, only when it has traffic.
  if (byVariation["default"]) {
    slices.push({ label: "default (error)", count: byVariation["default"], index: null });
  }
  return slices;
}

export interface EnvInsights {
  /** Total evaluations across all flags in the environment. */
  total: number;
  /** Flags that have at least one recorded evaluation. */
  activeFlags: number;
  /** Most recent evaluation across all flags, or null when there's no data. */
  lastEvaluatedAt: string | null;
  /** Per-flag counts, most-served first. */
  rows: InsightRow[];
  /** Aggregate serve reasons across the environment. */
  byReason: Record<string, number>;
  /** Evaluations per day over the trailing window, oldest → newest. */
  daily: { date: string; count: number }[];
}

/** UTC `YYYY-MM-DD` keys for the trailing `n` days, oldest → newest (today last). */
function lastNDays(n: number): string[] {
  const out: string[] = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** Environment-wide evaluation insights: totals, per-flag ranking, reasons. */
export async function getEnvInsights(envId: string): Promise<EnvInsights> {
  const { principal, projectId } = await requireSession();
  const { deps } = getServices();

  const [insights, flags] = await Promise.all([
    listInsights(deps, principal, envId),
    deps.flags.listFlags(principal.orgId, projectId),
  ]);
  const flagByKey = new Map(flags.map((f) => [f.key, f]));

  const byReason: Record<string, number> = {};
  const byDayTotal: Record<string, number> = {};
  let total = 0;
  let lastEvaluatedAt: string | null = null;
  const rows: InsightRow[] = insights.map((i) => {
    total += i.total;
    for (const [reason, count] of Object.entries(i.byReason)) {
      byReason[reason] = (byReason[reason] ?? 0) + count;
    }
    // `?? {}` guards insights docs written before per-day buckets existed.
    for (const [day, count] of Object.entries(i.byDay ?? {})) {
      byDayTotal[day] = (byDayTotal[day] ?? 0) + count;
    }
    if (i.lastEvaluatedAt && (lastEvaluatedAt === null || i.lastEvaluatedAt > lastEvaluatedAt)) {
      lastEvaluatedAt = i.lastEvaluatedAt;
    }
    const flag = flagByKey.get(i.flagKey);
    return {
      flagKey: i.flagKey,
      flagName: flag?.name ?? i.flagKey,
      archived: !!flag?.archivedAt || !flag, // deleted flags count as archived for display
      total: i.total,
      lastEvaluatedAt: i.lastEvaluatedAt,
      variations: variationSlices(flag, i.byVariation),
    };
  });
  rows.sort((a, b) => b.total - a.total);

  return {
    total,
    activeFlags: rows.filter((r) => r.total > 0).length,
    lastEvaluatedAt,
    rows,
    byReason,
    daily: lastNDays(14).map((date) => ({ date, count: byDayTotal[date] ?? 0 })),
  };
}

export async function getFlagRow(
  envId: string,
  flagKey: string,
): Promise<{ flag: Flag; config: FlagConfig | null } | null> {
  const { principal, projectId } = await requireSession();
  const { deps } = getServices();
  const flag = await deps.flags.getFlag(principal.orgId, projectId, flagKey);
  if (!flag) return null;
  return { flag, config: await deps.flags.getConfig(principal.orgId, envId, flagKey) };
}

/** An audit event with its actor resolved to a display label. */
export type AuditEntry = AuditEvent & { actorLabel: string };

/**
 * Recent audit events for the current tenant, newest first, with each actor
 * resolved to a readable label: the email captured on the event, else the
 * current member's email, else a shortened UID (for removed members / system).
 */
export async function listAudit(limit = 100): Promise<AuditEntry[]> {
  const { principal } = await requireSession();
  const { db, deps } = getServices();

  const [snap, members] = await Promise.all([
    db.collection("auditLogs").where("orgId", "==", principal.orgId).get(),
    deps.members.listByOrg(principal.orgId),
  ]);
  const emailByUser = new Map<string, string>();
  for (const m of members) if (m.email) emailByUser.set(m.userId, m.email);

  return snap.docs
    .map((d) => d.data() as AuditEvent)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, limit)
    .map((e) => ({ ...e, actorLabel: resolveActor(e, emailByUser) }));
}

function resolveActor(e: AuditEvent, emailByUser: Map<string, string>): string {
  if (e.actorId === "system") return "System";
  return e.actorEmail ?? emailByUser.get(e.actorId) ?? shortUid(e.actorId);
}

function shortUid(uid: string): string {
  return uid.length > 10 ? `${uid.slice(0, 6)}…${uid.slice(-4)}` : uid;
}
