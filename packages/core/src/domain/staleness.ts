import type { Flag } from "@launchsoftly/types";
import type { FlagInsights } from "../ports/index.js";

/** Result of assessing whether a flag looks like a cleanup candidate. */
export interface Staleness {
  stale: boolean;
  reasons: string[];
}

// A flag serving effectively one variation for this share of traffic is doing
// nothing useful — a cleanup candidate.
const DOMINANT_SHARE = 0.98;
const MIN_EVALS = 20;
// A temporary flag untouched for this long is probably forgotten.
const STALE_AGE_DAYS = 45;

/**
 * Heuristic "stale flag" detection, using collected insights. Pure and
 * deterministic. Archived flags are never flagged (already handled).
 */
export function assessStaleness(flag: Flag, insights: FlagInsights | null, now: Date): Staleness {
  if (flag.archivedAt) return { stale: false, reasons: [] };
  const reasons: string[] = [];

  // 1. One variation dominates traffic.
  if (insights && insights.total >= MIN_EVALS) {
    let topIndex = -1;
    let topCount = 0;
    for (const [key, count] of Object.entries(insights.byVariation)) {
      if (count > topCount) { topCount = count; topIndex = Number(key); }
    }
    const share = topCount / insights.total;
    if (share >= DOMINANT_SHARE) {
      const label = flag.variations[topIndex]?.name ?? `variation ${topIndex}`;
      reasons.push(`Serving “${label}” to ${Math.round(share * 100)}% of ${insights.total.toLocaleString()} evaluations`);
    }
  }

  // 2. Temporary flag unchanged for a long time.
  const updated = new Date(flag.updatedAt);
  if (flag.temporary && !Number.isNaN(updated.getTime())) {
    const ageDays = (now.getTime() - updated.getTime()) / (1000 * 60 * 60 * 24);
    if (ageDays >= STALE_AGE_DAYS) {
      reasons.push(`Temporary flag unchanged for ${Math.floor(ageDays)} days`);
    }
  }

  return { stale: reasons.length > 0, reasons };
}
