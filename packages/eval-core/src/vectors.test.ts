import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { EnvFlagSnapshot, EvalContext, Flag, FlagValue } from "@launchsoftly/types";
import { evaluate, murmur3_32 } from "./index.js";

interface Vectors {
  murmur3: { input: string; hash: number }[];
  evaluations: {
    name: string;
    snapshot: EnvFlagSnapshot;
    flagKey: string;
    context: EvalContext;
    defaultValue: FlagValue;
    expected: { value: FlagValue; variationIndex: number | null; reasonKind: string };
  }[];
}

const vectorsPath = join(dirname(fileURLToPath(import.meta.url)), "..", "test-vectors.json");
const vectors = JSON.parse(readFileSync(vectorsPath, "utf8")) as Vectors;

// The reference implementation must reproduce the shared vectors — this is the
// contract the Swift/Dart/Kotlin ports are held to as well.
test("murmur3 vectors", () => {
  for (const v of vectors.murmur3) {
    assert.equal(murmur3_32(v.input), v.hash, `murmur3(${JSON.stringify(v.input)})`);
  }
});

test("evaluation vectors", () => {
  for (const v of vectors.evaluations) {
    const def = v.snapshot.flags[v.flagKey];
    const flag: Flag | undefined = def
      ? { orgId: "", projectId: "", key: def.key, kind: def.kind, name: def.key, variations: def.variations, tags: [], temporary: false, createdAt: "", updatedAt: "" }
      : undefined;
    const r = evaluate({
      flag,
      config: v.snapshot.configs[v.flagKey],
      segments: v.snapshot.segments,
      context: v.context,
      defaultValue: v.defaultValue,
    });
    assert.deepEqual(
      { value: r.value, variationIndex: r.variationIndex, reasonKind: r.reason.kind },
      v.expected,
      `eval: ${v.name}`,
    );
  }
});
