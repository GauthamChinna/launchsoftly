import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flag } from "@launchsoftly/types";
import type { FlagInsights } from "../ports/index.js";
import { assessStaleness } from "./staleness.js";

const NOW = new Date("2026-07-02T00:00:00.000Z");

function flag(over: Partial<Flag> = {}): Flag {
  return {
    orgId: "o", projectId: "p", key: "f", kind: "boolean", name: "F",
    variations: [{ value: false, name: "off" }, { value: true, name: "on" }],
    tags: [], temporary: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z",
    ...over,
  };
}
function insights(byVariation: Record<string, number>): FlagInsights {
  const total = Object.values(byVariation).reduce((a, b) => a + b, 0);
  return { orgId: "o", projectId: "p", envId: "e", flagKey: "f", total, byVariation, byReason: {}, byDay: {}, lastEvaluatedAt: "" };
}

test("flag serving one variation to ~all traffic is stale", () => {
  const s = assessStaleness(flag(), insights({ "1": 995, "0": 5 }), NOW);
  assert.equal(s.stale, true);
  assert.match(s.reasons[0]!, /Serving “on” to 100% of/);
});

test("evenly-split flag is not stale", () => {
  const s = assessStaleness(flag(), insights({ "0": 500, "1": 500 }), NOW);
  assert.equal(s.stale, false);
});

test("below the evaluation threshold is not stale on distribution alone", () => {
  const s = assessStaleness(flag(), insights({ "1": 10 }), NOW);
  assert.equal(s.stale, false);
});

test("temporary flag unchanged for a long time is stale", () => {
  const s = assessStaleness(flag({ temporary: true, updatedAt: "2026-04-01T00:00:00.000Z" }), null, NOW);
  assert.equal(s.stale, true);
  assert.match(s.reasons[0]!, /Temporary flag unchanged/);
});

test("recent temporary flag is not stale", () => {
  const s = assessStaleness(flag({ temporary: true, updatedAt: "2026-06-25T00:00:00.000Z" }), null, NOW);
  assert.equal(s.stale, false);
});

test("archived flags are never flagged stale", () => {
  const s = assessStaleness(flag({ archivedAt: "2026-06-01T00:00:00.000Z", temporary: true, updatedAt: "2026-01-01T00:00:00.000Z" }), insights({ "1": 1000 }), NOW);
  assert.equal(s.stale, false);
});
