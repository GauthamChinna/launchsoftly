import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  EvalContext,
  Flag,
  FlagConfig,
  Segment,
  VariationOrRollout,
} from "@launchsoftly/types";
import { bucketValue, evaluate, murmur3_32, pickBucket } from "./index.js";

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function boolFlag(): Flag {
  return {
    orgId: "o1",
    projectId: "p1",
    key: "f1",
    kind: "boolean",
    name: "Flag 1",
    variations: [{ value: false, name: "off" }, { value: true, name: "on" }],
    tags: [],
    temporary: false,
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
  };
}

function config(over: Partial<FlagConfig> = {}): FlagConfig {
  return {
    orgId: "o1",
    projectId: "p1",
    envId: "e1",
    flagKey: "f1",
    on: true,
    targets: [],
    rules: [],
    fallthrough: { variation: 0 },
    offVariation: 0,
    version: 1,
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...over,
  };
}

function ctx(key: string, attributes: Record<string, unknown> = {}): EvalContext {
  return { key, attributes } as EvalContext;
}

const noSegments: Record<string, Segment> = {};

// ---------------------------------------------------------------------------
// murmur3 — pinned vectors (ports MUST reproduce these exactly)
// ---------------------------------------------------------------------------

test("murmur3_32 matches reference vectors", () => {
  assert.equal(murmur3_32(""), 0);
  assert.equal(murmur3_32("0"), 3530670207);
  assert.equal(murmur3_32("hello"), 613153351);
  assert.equal(murmur3_32("The quick brown fox jumps over the lazy dog"), 776992547);
});

test("bucketValue is stable and in [0,1)", () => {
  const v = bucketValue("f1", "user-42");
  assert.ok(v >= 0 && v < 1);
  assert.equal(v, bucketValue("f1", "user-42")); // deterministic
  assert.notEqual(bucketValue("f1", "user-42"), bucketValue("f2", "user-42"));
});

test("pickBucket walks cumulative weights", () => {
  const buckets = [
    { variation: 0, weight: 30000 },
    { variation: 1, weight: 70000 },
  ];
  assert.equal(pickBucket(0.1, buckets), 0); // 10000 < 30000
  assert.equal(pickBucket(0.5, buckets), 1); // 50000 >= 30000
  assert.equal(pickBucket(0.999, buckets), 1);
});

// ---------------------------------------------------------------------------
// evaluate — precedence & paths
// ---------------------------------------------------------------------------

test("flag off serves offVariation", () => {
  const r = evaluate({
    flag: boolFlag(),
    config: config({ on: false, offVariation: 0 }),
    segments: noSegments,
    context: ctx("u1"),
    defaultValue: true,
  });
  assert.equal(r.value, false);
  assert.equal(r.reason.kind, "OFF");
});

test("missing flag returns default + error reason", () => {
  const r = evaluate({
    flag: undefined,
    config: undefined,
    segments: noSegments,
    context: ctx("u1"),
    defaultValue: "fallback",
  });
  assert.equal(r.value, "fallback");
  assert.equal(r.variationIndex, null);
  assert.deepEqual(r.reason, { kind: "ERROR", error: "FLAG_NOT_FOUND" });
});

test("individual target beats rules and fallthrough", () => {
  const r = evaluate({
    flag: boolFlag(),
    config: config({
      targets: [{ variation: 1, keys: ["vip"] }],
      fallthrough: { variation: 0 },
    }),
    segments: noSegments,
    context: ctx("vip"),
    defaultValue: false,
  });
  assert.equal(r.value, true);
  assert.equal(r.reason.kind, "TARGET_MATCH");
});

test("rule clause matches on a custom attribute", () => {
  const r = evaluate({
    flag: boolFlag(),
    config: config({
      rules: [
        {
          id: "r1",
          clauses: [{ attribute: "attributes.country", op: "in", values: ["IN"] }],
          serve: { variation: 1 },
        },
      ],
    }),
    segments: noSegments,
    context: ctx("u1", { country: "IN" }),
    defaultValue: false,
  });
  assert.equal(r.value, true);
  assert.equal(r.reason.kind, "RULE_MATCH");
});

test("non-matching rule falls through", () => {
  const r = evaluate({
    flag: boolFlag(),
    config: config({
      rules: [
        {
          id: "r1",
          clauses: [{ attribute: "attributes.country", op: "in", values: ["IN"] }],
          serve: { variation: 1 },
        },
      ],
      fallthrough: { variation: 0 },
    }),
    segments: noSegments,
    context: ctx("u1", { country: "US" }),
    defaultValue: false,
  });
  assert.equal(r.value, false);
  assert.equal(r.reason.kind, "FALLTHROUGH");
});

test("segmentMatch clause resolves via segment membership", () => {
  const segments: Record<string, Segment> = {
    beta: {
      orgId: "o1",
      projectId: "p1",
      key: "beta",
      name: "Beta",
      included: ["u1"],
      excluded: [],
      rules: [],
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-01T00:00:00.000Z",
    },
  };
  const cfg = config({
    rules: [
      { id: "r1", clauses: [{ attribute: "", op: "segmentMatch", values: ["beta"] }], serve: { variation: 1 } },
    ],
  });
  assert.equal(evaluate({ flag: boolFlag(), config: cfg, segments, context: ctx("u1"), defaultValue: false }).value, true);
  assert.equal(evaluate({ flag: boolFlag(), config: cfg, segments, context: ctx("u2"), defaultValue: false }).value, false);
});

test("percentage rollout splits traffic and is sticky", () => {
  const fallthrough: VariationOrRollout = {
    rollout: {
      buckets: [
        { variation: 0, weight: 50000 },
        { variation: 1, weight: 50000 },
      ],
    },
  };
  const cfg = config({ fallthrough });
  const flag = boolFlag();

  let on = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const r = evaluate({ flag, config: cfg, segments: noSegments, context: ctx(`user-${i}`), defaultValue: false });
    if (r.value === true) on++;
  }
  // ~50/50 within a tolerance band.
  const ratio = on / N;
  assert.ok(ratio > 0.44 && ratio < 0.56, `rollout ratio out of band: ${ratio}`);

  // Sticky: same key → same variation across calls.
  const a = evaluate({ flag, config: cfg, segments: noSegments, context: ctx("user-7"), defaultValue: false });
  const b = evaluate({ flag, config: cfg, segments: noSegments, context: ctx("user-7"), defaultValue: false });
  assert.equal(a.value, b.value);
});

test("negate inverts a clause", () => {
  const cfg = config({
    rules: [
      {
        id: "r1",
        clauses: [{ attribute: "attributes.country", op: "in", values: ["US"], negate: true }],
        serve: { variation: 1 },
      },
    ],
    fallthrough: { variation: 0 },
  });
  // country != US → matches negated clause → variation 1
  assert.equal(evaluate({ flag: boolFlag(), config: cfg, segments: noSegments, context: ctx("u1", { country: "IN" }), defaultValue: false }).value, true);
  assert.equal(evaluate({ flag: boolFlag(), config: cfg, segments: noSegments, context: ctx("u1", { country: "US" }), defaultValue: false }).value, false);
});
