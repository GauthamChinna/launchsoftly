import type { EvalEvent, Principal } from "@launchsoftly/types";
import type { FlagInsights, FlagInsightsDelta } from "../ports/index.js";
import { authorize } from "../domain/rbac.js";
import type { UseCaseDeps } from "./deps.js";

/**
 * Records a batch of SDK-reported evaluation events as aggregated counts. No
 * Principal — the gateway already authenticated the SDK key and resolved the
 * tenant/environment. Events are folded into per-flag deltas (total, per
 * variation, per reason) and applied atomically.
 */
export async function recordEvaluations(
  deps: UseCaseDeps,
  input: { orgId: string; projectId: string; envId: string; events: EvalEvent[] },
): Promise<number> {
  if (input.events.length === 0) return 0;

  const perFlag = new Map<string, FlagInsightsDelta>();
  for (const e of input.events) {
    let delta = perFlag.get(e.flagKey);
    if (!delta) {
      delta = {
        orgId: input.orgId, projectId: input.projectId, envId: input.envId, flagKey: e.flagKey,
        total: 0, byVariation: {}, byReason: {}, byDay: {}, lastEvaluatedAt: e.at,
      };
      perFlag.set(e.flagKey, delta);
    }
    delta.total += 1;
    // `== null` catches both null and an omitted key (native encoders often drop nil).
    const vKey = e.variationIndex == null ? "default" : String(e.variationIndex);
    delta.byVariation[vKey] = (delta.byVariation[vKey] ?? 0) + 1;
    delta.byReason[e.reasonKind] = (delta.byReason[e.reasonKind] ?? 0) + 1;
    // Bucket by UTC day (leading YYYY-MM-DD of the ISO timestamp) for trend charts.
    const dayKey = e.at.slice(0, 10);
    delta.byDay[dayKey] = (delta.byDay[dayKey] ?? 0) + 1;
    if (e.at > delta.lastEvaluatedAt) delta.lastEvaluatedAt = e.at;
  }

  for (const delta of perFlag.values()) {
    await deps.insights.applyDelta(delta);
  }
  return input.events.length;
}

export async function getFlagInsights(
  deps: UseCaseDeps,
  principal: Principal,
  envId: string,
  flagKey: string,
): Promise<FlagInsights | null> {
  authorize(principal, principal.orgId, "flag.read");
  return deps.insights.get(principal.orgId, envId, flagKey);
}

export async function listInsights(
  deps: UseCaseDeps,
  principal: Principal,
  envId: string,
): Promise<FlagInsights[]> {
  authorize(principal, principal.orgId, "flag.read");
  return deps.insights.listByEnv(principal.orgId, envId);
}
