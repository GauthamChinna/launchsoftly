import type {
  Clause,
  EvalContext,
  EvalResult,
  Flag,
  FlagConfig,
  FlagValue,
  JsonValue,
  Segment,
  SegmentKey,
  TargetingRule,
  VariationOrRollout,
} from "@launchsoftly/types";
import { bucketValue, pickBucket } from "./bucket.js";
import { compareSemVer } from "./semver.js";

/** Everything the pure evaluator needs — no I/O, fully deterministic. */
export interface EvalInputs {
  flag: Flag | undefined;
  config: FlagConfig | undefined;
  segments: Record<SegmentKey, Segment>;
  context: EvalContext;
  defaultValue: FlagValue;
}

/**
 * Evaluate a flag for a context. This function is the canonical spec: every
 * SDK (Kotlin/Swift/Dart) mirrors this control flow and must match the shared
 * test vectors exactly.
 */
export function evaluate(inputs: EvalInputs): EvalResult {
  const { flag, config, segments, context, defaultValue } = inputs;

  if (!flag || !config) {
    return {
      value: defaultValue,
      variationIndex: null,
      reason: { kind: "ERROR", error: "FLAG_NOT_FOUND" },
    };
  }
  if (!context.key) {
    return {
      value: defaultValue,
      variationIndex: null,
      reason: { kind: "ERROR", error: "USER_NOT_SPECIFIED" },
    };
  }

  // 1. Flag off → serve the off variation.
  if (!config.on) {
    return resolveIndex(flag, config.offVariation, { kind: "OFF" }, defaultValue);
  }

  // 2. Individual targets (fastest path, highest precedence).
  for (const target of config.targets) {
    if (target.keys.includes(context.key)) {
      return resolveIndex(
        flag,
        target.variation,
        { kind: "TARGET_MATCH" },
        defaultValue,
      );
    }
  }

  // 3. Rules in order — first match wins.
  for (let i = 0; i < config.rules.length; i++) {
    const rule = config.rules[i]!;
    if (ruleMatches(rule, context, segments)) {
      return resolveServe(
        flag,
        config.flagKey,
        rule.serve,
        context,
        { kind: "RULE_MATCH", ruleId: rule.id, ruleIndex: i },
        defaultValue,
      );
    }
  }

  // 4. Fallthrough.
  return resolveServe(
    flag,
    config.flagKey,
    config.fallthrough,
    context,
    { kind: "FALLTHROUGH" },
    defaultValue,
  );
}

// ---------------------------------------------------------------------------
// Variation resolution
// ---------------------------------------------------------------------------

function resolveIndex(
  flag: Flag,
  index: number,
  reason: EvalResult["reason"],
  defaultValue: FlagValue,
): EvalResult {
  const variation = flag.variations[index];
  if (!variation) {
    return {
      value: defaultValue,
      variationIndex: null,
      reason: { kind: "ERROR", error: "MALFORMED_FLAG" },
    };
  }
  return { value: variation.value, variationIndex: index, reason };
}

function resolveServe(
  flag: Flag,
  flagKey: string,
  serve: VariationOrRollout,
  context: EvalContext,
  reason: EvalResult["reason"],
  defaultValue: FlagValue,
): EvalResult {
  if (typeof serve.variation === "number") {
    return resolveIndex(flag, serve.variation, reason, defaultValue);
  }
  if (serve.rollout) {
    const bucketBy = serve.rollout.bucketBy
      ? String(getAttribute(context, serve.rollout.bucketBy) ?? context.key)
      : context.key;
    const index = pickBucket(
      bucketValue(flagKey, bucketBy),
      serve.rollout.buckets,
    );
    return resolveIndex(flag, index, reason, defaultValue);
  }
  return {
    value: defaultValue,
    variationIndex: null,
    reason: { kind: "ERROR", error: "MALFORMED_FLAG" },
  };
}

// ---------------------------------------------------------------------------
// Rule & clause matching
// ---------------------------------------------------------------------------

function ruleMatches(
  rule: TargetingRule,
  context: EvalContext,
  segments: Record<SegmentKey, Segment>,
): boolean {
  // All clauses must match (AND).
  return rule.clauses.every((c) => clauseMatches(c, context, segments));
}

function clauseMatches(
  clause: Clause,
  context: EvalContext,
  segments: Record<SegmentKey, Segment>,
  visitedSegments: Set<SegmentKey> = new Set(),
): boolean {
  let result: boolean;

  if (clause.op === "segmentMatch") {
    result = clause.values.some(
      (segKey) =>
        typeof segKey === "string" &&
        contextInSegment(segKey, context, segments, visitedSegments),
    );
  } else {
    const actual = getAttribute(context, clause.attribute);
    if (Array.isArray(actual)) {
      // Multi-valued attribute: match if ANY element satisfies the clause.
      result = actual.some((a) => clause.values.some((v) => compare(clause.op, a, v)));
    } else {
      result = clause.values.some((v) => compare(clause.op, actual, v));
    }
  }

  return clause.negate ? !result : result;
}

function contextInSegment(
  segKey: SegmentKey,
  context: EvalContext,
  segments: Record<SegmentKey, Segment>,
  visited: Set<SegmentKey>,
): boolean {
  if (visited.has(segKey)) return false; // guard against cyclic segment refs
  const segment = segments[segKey];
  if (!segment) return false;
  visited.add(segKey);

  if (segment.excluded.includes(context.key)) return false;
  if (segment.included.includes(context.key)) return true;

  return segment.rules.some((rule) =>
    rule.clauses.every((c) => clauseMatches(c, context, segments, visited)),
  );
}

// ---------------------------------------------------------------------------
// Attribute access & comparison
// ---------------------------------------------------------------------------

/** Reads a dotted path from the context: "key", "kind", "attributes.country". */
export function getAttribute(context: EvalContext, path: string): JsonValue | undefined {
  if (path === "key") return context.key;
  if (path === "kind") return context.kind ?? null;
  if (path === "anonymous") return context.anonymous ?? false;

  const parts = path.startsWith("attributes.")
    ? path.slice("attributes.".length).split(".")
    : path.split(".");

  let cur: JsonValue | undefined = context.attributes as JsonValue | undefined;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, JsonValue>)[part];
  }
  return cur;
}

function compare(op: Clause["op"], actual: JsonValue | undefined, expected: JsonValue): boolean {
  switch (op) {
    case "in":
    case "equals":
      return actual === expected;
    case "notIn":
    case "notEquals":
      return actual !== expected;
    case "contains":
      return typeof actual === "string" && typeof expected === "string"
        ? actual.includes(expected)
        : false;
    case "startsWith":
      return typeof actual === "string" && typeof expected === "string"
        ? actual.startsWith(expected)
        : false;
    case "endsWith":
      return typeof actual === "string" && typeof expected === "string"
        ? actual.endsWith(expected)
        : false;
    case "greaterThan":
      return numericCompare(actual, expected, (a, b) => a > b);
    case "lessThan":
      return numericCompare(actual, expected, (a, b) => a < b);
    case "greaterThanOrEqual":
      return numericCompare(actual, expected, (a, b) => a >= b);
    case "lessThanOrEqual":
      return numericCompare(actual, expected, (a, b) => a <= b);
    case "regexMatch":
      if (typeof actual !== "string" || typeof expected !== "string") return false;
      try {
        return new RegExp(expected).test(actual);
      } catch {
        return false;
      }
    case "semVerEqual":
      return compareSemVer(actual, expected) === 0;
    case "semVerGreaterThan": {
      const c = compareSemVer(actual, expected);
      return c === 1;
    }
    case "semVerLessThan": {
      const c = compareSemVer(actual, expected);
      return c === -1;
    }
    case "segmentMatch":
      return false; // handled upstream in clauseMatches
    default:
      return false;
  }
}

function numericCompare(
  actual: JsonValue | undefined,
  expected: JsonValue,
  cmp: (a: number, b: number) => boolean,
): boolean {
  return typeof actual === "number" && typeof expected === "number"
    ? cmp(actual, expected)
    : false;
}
