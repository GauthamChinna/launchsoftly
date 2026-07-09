/**
 * Generates the canonical cross-language test vectors from the reference
 * implementation. Every SDK port (Swift, Dart, Kotlin) loads the emitted
 * test-vectors.json and must reproduce these outputs exactly — that's what
 * keeps the ports from drifting.
 *
 *   pnpm --filter @launchsoftly/eval-core gen:vectors
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type {
  EnvFlagSnapshot,
  EvalContext,
  Flag,
  FlagConfig,
  FlagValue,
  Segment,
  Variation,
} from "@launchsoftly/types";
import { evaluate, murmur3_32 } from "../src/index.js";

// --- helpers to assemble a one-flag snapshot per scenario ------------------

function flag(key: string, variations: Variation[], kind: Flag["kind"] = "boolean"): Flag {
  return {
    orgId: "o", projectId: "p", key, kind, name: key, variations, tags: [],
    temporary: false, createdAt: "", updatedAt: "",
  };
}
function config(key: string, over: Partial<FlagConfig>): FlagConfig {
  return {
    orgId: "o", projectId: "p", envId: "e", flagKey: key, on: true, targets: [],
    rules: [], fallthrough: { variation: 0 }, offVariation: 0, version: 1, updatedAt: "",
    ...over,
  };
}
function snapshot(f: Flag, c: FlagConfig, segments: Record<string, Segment> = {}): EnvFlagSnapshot {
  return {
    envId: "e",
    flags: { [f.key]: { key: f.key, kind: f.kind, variations: f.variations } },
    configs: { [c.flagKey]: c },
    segments,
    version: c.version,
  };
}

const BOOL: Variation[] = [{ value: false, name: "off" }, { value: true, name: "on" }];

interface EvalCase {
  name: string;
  snapshot: EnvFlagSnapshot;
  flagKey: string;
  context: EvalContext;
  defaultValue: FlagValue;
}

// --- scenarios -------------------------------------------------------------

const cases: EvalCase[] = [
  {
    name: "flag off serves off variation",
    snapshot: snapshot(flag("f", BOOL), config("f", { on: false })),
    flagKey: "f", context: { key: "u1" }, defaultValue: false,
  },
  {
    name: "flag on fallthrough true",
    snapshot: snapshot(flag("f", BOOL), config("f", { on: true, fallthrough: { variation: 1 } })),
    flagKey: "f", context: { key: "u1" }, defaultValue: false,
  },
  {
    name: "individual target beats fallthrough",
    snapshot: snapshot(flag("f", BOOL), config("f", { targets: [{ variation: 1, keys: ["vip"] }], fallthrough: { variation: 0 } })),
    flagKey: "f", context: { key: "vip" }, defaultValue: false,
  },
  {
    name: "rule match on attribute",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { variation: 0 },
      rules: [{ id: "r1", clauses: [{ attribute: "attributes.country", op: "in", values: ["IN"] }], serve: { variation: 1 } }],
    })),
    flagKey: "f", context: { key: "u", attributes: { country: "IN" } }, defaultValue: false,
  },
  {
    name: "rule not matched → fallthrough",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { variation: 0 },
      rules: [{ id: "r1", clauses: [{ attribute: "attributes.country", op: "in", values: ["IN"] }], serve: { variation: 1 } }],
    })),
    flagKey: "f", context: { key: "u", attributes: { country: "US" } }, defaultValue: false,
  },
  {
    name: "negated clause",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { variation: 0 },
      rules: [{ id: "r1", clauses: [{ attribute: "attributes.country", op: "in", values: ["US"], negate: true }], serve: { variation: 1 } }],
    })),
    flagKey: "f", context: { key: "u", attributes: { country: "IN" } }, defaultValue: false,
  },
  {
    name: "segment match",
    snapshot: snapshot(
      flag("f", BOOL),
      config("f", { rules: [{ id: "r1", clauses: [{ attribute: "", op: "segmentMatch", values: ["beta"] }], serve: { variation: 1 } }] }),
      { beta: { orgId: "o", projectId: "p", key: "beta", name: "beta", included: ["u1"], excluded: [], rules: [], createdAt: "", updatedAt: "" } },
    ),
    flagKey: "f", context: { key: "u1" }, defaultValue: false,
  },
  {
    name: "rollout sticky bucket user-1",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { rollout: { buckets: [{ variation: 0, weight: 50000 }, { variation: 1, weight: 50000 }] } },
    })),
    flagKey: "f", context: { key: "user-1" }, defaultValue: false,
  },
  {
    name: "rollout sticky bucket user-2",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { rollout: { buckets: [{ variation: 0, weight: 50000 }, { variation: 1, weight: 50000 }] } },
    })),
    flagKey: "f", context: { key: "user-2" }, defaultValue: false,
  },
  {
    name: "multivariate string flag rule",
    snapshot: snapshot(
      flag("theme", [{ value: "control", name: "control" }, { value: "treatment", name: "treatment" }], "string"),
      config("theme", {
        fallthrough: { variation: 0 },
        rules: [{ id: "r1", clauses: [{ attribute: "attributes.plan", op: "in", values: ["pro"] }], serve: { variation: 1 } }],
      }),
    ),
    flagKey: "theme", context: { key: "u", attributes: { plan: "pro" } }, defaultValue: "default",
  },
  {
    name: "missing flag returns default",
    snapshot: snapshot(flag("f", BOOL), config("f", {})),
    flagKey: "does-not-exist", context: { key: "u" }, defaultValue: true,
  },
  {
    name: "numeric greaterThan clause",
    snapshot: snapshot(flag("f", BOOL), config("f", {
      fallthrough: { variation: 0 },
      rules: [{ id: "r1", clauses: [{ attribute: "attributes.age", op: "greaterThan", values: [18] }], serve: { variation: 1 } }],
    })),
    flagKey: "f", context: { key: "u", attributes: { age: 21 } }, defaultValue: false,
  },
];

// Mirror the SDK's local evaluation: build a Flag from the snapshot's flag def.
function runCase(c: EvalCase) {
  const def = c.snapshot.flags[c.flagKey];
  const f: Flag | undefined = def
    ? { orgId: "", projectId: "", key: def.key, kind: def.kind, name: def.key, variations: def.variations, tags: [], temporary: false, createdAt: "", updatedAt: "" }
    : undefined;
  const r = evaluate({ flag: f, config: c.snapshot.configs[c.flagKey], segments: c.snapshot.segments, context: c.context, defaultValue: c.defaultValue });
  return { value: r.value, variationIndex: r.variationIndex, reasonKind: r.reason.kind };
}

const output = {
  _comment: "Canonical cross-language test vectors — generated from @launchsoftly/eval-core. Do not edit by hand; run gen:vectors.",
  murmur3: ["", "0", "hello", "The quick brown fox jumps over the lazy dog", "user-1", "user-2", "f.user-1"].map((input) => ({
    input,
    hash: murmur3_32(input),
  })),
  evaluations: cases.map((c) => ({
    name: c.name,
    snapshot: c.snapshot,
    flagKey: c.flagKey,
    context: c.context,
    defaultValue: c.defaultValue,
    expected: runCase(c),
  })),
};

const outPath = join(dirname(fileURLToPath(import.meta.url)), "..", "test-vectors.json");
writeFileSync(outPath, JSON.stringify(output, null, 2) + "\n");
console.log(`Wrote ${output.evaluations.length} eval + ${output.murmur3.length} murmur vectors to ${outPath}`);
