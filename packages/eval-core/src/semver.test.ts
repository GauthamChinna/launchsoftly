import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flag, FlagConfig } from "@launchsoftly/types";
import { compareSemVer, evaluate } from "./index.js";

test("compareSemVer orders versions", () => {
  assert.equal(compareSemVer("2.4.1", "2.4.0"), 1);
  assert.equal(compareSemVer("2.4.0", "2.4.1"), -1);
  assert.equal(compareSemVer("2.4.1", "2.4.1"), 0);
  assert.equal(compareSemVer("2.10.0", "2.9.9"), 1); // numeric, not lexicographic
  assert.equal(compareSemVer("3", "2.9.9"), 1); // missing parts default to 0
  assert.equal(compareSemVer("1.0.0-alpha", "1.0.0"), -1); // prerelease < release
  assert.equal(compareSemVer("not-a-version", "1.0.0"), null);
});

const flag: Flag = {
  orgId: "o", projectId: "p", key: "f", kind: "boolean", name: "F",
  variations: [{ value: false, name: "off" }, { value: true, name: "on" }],
  tags: [], temporary: false, createdAt: "", updatedAt: "",
};

function evalWithVersionRule(op: "semVerGreaterThan" | "semVerLessThan" | "semVerEqual", target: string, appVersion: string) {
  const config: FlagConfig = {
    orgId: "o", projectId: "p", envId: "e", flagKey: "f", on: true, targets: [],
    rules: [{ id: "r", clauses: [{ attribute: "attributes.appVersion", op, values: [target] }], serve: { variation: 1 } }],
    fallthrough: { variation: 0 }, offVariation: 0, version: 1, updatedAt: "",
  };
  return evaluate({ flag, config, segments: {}, context: { key: "u", attributes: { appVersion } }, defaultValue: false });
}

test("semVerGreaterThan rule targets newer app versions", () => {
  assert.equal(evalWithVersionRule("semVerGreaterThan", "2.0.0", "2.4.1").value, true);  // 2.4.1 > 2.0.0
  assert.equal(evalWithVersionRule("semVerGreaterThan", "2.0.0", "1.9.0").value, false); // 1.9.0 !> 2.0.0
  assert.equal(evalWithVersionRule("semVerGreaterThan", "2.0.0", "2.0.0").value, false); // equal, not greater
});

test("semVerLessThan and semVerEqual", () => {
  assert.equal(evalWithVersionRule("semVerLessThan", "2.0.0", "1.5.0").value, true);
  assert.equal(evalWithVersionRule("semVerLessThan", "2.0.0", "2.5.0").value, false);
  assert.equal(evalWithVersionRule("semVerEqual", "2.4.1", "2.4.1").value, true);
  assert.equal(evalWithVersionRule("semVerEqual", "2.4.1", "2.4.2").value, false);
});
