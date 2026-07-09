import assert from "node:assert/strict";
import { test } from "node:test";
import type { EvalEvent, Principal } from "@launchsoftly/types";
import type { FlagInsights, FlagInsightsDelta, InsightsRepository } from "../ports/index.js";
import type { UseCaseDeps } from "./deps.js";
import { getFlagInsights, recordEvaluations } from "./insights.js";

/** In-memory insights store that actually accumulates deltas (like the real increments). */
class FakeInsights implements InsightsRepository {
  m = new Map<string, FlagInsights>();
  private k(o: string, e: string, f: string) { return `${o}/${e}/${f}`; }
  async applyDelta(d: FlagInsightsDelta) {
    const key = this.k(d.orgId, d.envId, d.flagKey);
    const cur = this.m.get(key) ?? {
      orgId: d.orgId, projectId: d.projectId, envId: d.envId, flagKey: d.flagKey,
      total: 0, byVariation: {}, byReason: {}, byDay: {}, lastEvaluatedAt: "",
    };
    cur.total += d.total;
    for (const [k, n] of Object.entries(d.byVariation)) cur.byVariation[k] = (cur.byVariation[k] ?? 0) + n;
    for (const [k, n] of Object.entries(d.byReason)) cur.byReason[k] = (cur.byReason[k] ?? 0) + n;
    for (const [k, n] of Object.entries(d.byDay)) cur.byDay[k] = (cur.byDay[k] ?? 0) + n;
    if (d.lastEvaluatedAt > cur.lastEvaluatedAt) cur.lastEvaluatedAt = d.lastEvaluatedAt;
    this.m.set(key, cur);
  }
  async get(o: string, e: string, f: string) { return this.m.get(this.k(o, e, f)) ?? null; }
  async listByEnv(o: string, e: string) { return [...this.m.values()].filter((x) => x.orgId === o && x.envId === e); }
}

function makeDeps(insights: FakeInsights): UseCaseDeps {
  return {
    insights,
    orgs: {} as never, projects: {} as never, envs: {} as never, flags: {} as never,
    segments: {} as never, members: {} as never, invitations: {} as never, sdkKeys: {} as never,
    changeRequests: {} as never, hasher: {} as never, audit: {} as never, clock: {} as never, ids: {} as never,
  };
}

const ev = (flagKey: string, variationIndex: number | null, reasonKind: string, at: string): EvalEvent =>
  ({ flagKey, variationIndex, reasonKind, contextKey: "u", at });

const reader: Principal = { userId: "u1", orgId: "o1", role: "reader" };

test("aggregates a batch into per-flag / per-variation / per-reason counts", async () => {
  const insights = new FakeInsights();
  const deps = makeDeps(insights);
  const n = await recordEvaluations(deps, {
    orgId: "o1", projectId: "p1", envId: "e1",
    events: [
      ev("checkout", 1, "FALLTHROUGH", "2026-07-01T00:00:01.000Z"),
      ev("checkout", 1, "RULE_MATCH", "2026-07-01T00:00:02.000Z"),
      ev("checkout", 0, "FALLTHROUGH", "2026-07-01T00:00:03.000Z"),
      ev("banner", null, "ERROR", "2026-07-01T00:00:00.000Z"),
    ],
  });
  assert.equal(n, 4);

  const checkout = await insights.get("o1", "e1", "checkout");
  assert.equal(checkout?.total, 3);
  assert.deepEqual(checkout?.byVariation, { "1": 2, "0": 1 });
  assert.deepEqual(checkout?.byReason, { FALLTHROUGH: 2, RULE_MATCH: 1 });
  assert.deepEqual(checkout?.byDay, { "2026-07-01": 3 }); // all three on the same UTC day
  assert.equal(checkout?.lastEvaluatedAt, "2026-07-01T00:00:03.000Z");

  const banner = await insights.get("o1", "e1", "banner");
  assert.equal(banner?.total, 1);
  assert.deepEqual(banner?.byVariation, { default: 1 }); // null index bucketed as "default"
});

test("counts accumulate across batches", async () => {
  const insights = new FakeInsights();
  const deps = makeDeps(insights);
  await recordEvaluations(deps, { orgId: "o1", projectId: "p1", envId: "e1", events: [ev("f", 1, "FALLTHROUGH", "a")] });
  await recordEvaluations(deps, { orgId: "o1", projectId: "p1", envId: "e1", events: [ev("f", 1, "FALLTHROUGH", "b")] });
  assert.equal((await insights.get("o1", "e1", "f"))?.total, 2);
});

test("empty batch is a no-op", async () => {
  const insights = new FakeInsights();
  assert.equal(await recordEvaluations(makeDeps(insights), { orgId: "o1", projectId: "p1", envId: "e1", events: [] }), 0);
});

test("reading insights is allowed for any member (reader has flag.read)", async () => {
  const insights = new FakeInsights();
  const deps = makeDeps(insights);
  await recordEvaluations(deps, { orgId: "o1", projectId: "p1", envId: "e1", events: [ev("f", 0, "OFF", "a")] });
  const view = await getFlagInsights(deps, reader, "e1", "f");
  assert.equal(view?.total, 1);
});
