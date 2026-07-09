/**
 * @launchsoftly/types — shared domain types + SDK wire protocol.
 *
 * This package is the single source of truth for the contracts that cross
 * boundaries: the persisted domain model, and the wire protocol that SDKs
 * speak to the gateway. NOTHING here imports infrastructure (no firebase, no
 * postgres) — that is the whole point of keeping the model portable.
 */

// ---------------------------------------------------------------------------
// Identifiers & primitives
// ---------------------------------------------------------------------------

export type OrgId = string;
export type ProjectId = string;
export type EnvId = string;
export type FlagKey = string;
export type SegmentKey = string;
export type UserId = string;

/** JSON-serialisable value a multivariate flag can resolve to. */
export type FlagValue = boolean | number | string | JsonObject | JsonArray;
export type JsonPrimitive = string | number | boolean | null;
export type JsonObject = { [key: string]: JsonValue };
export type JsonArray = JsonValue[];
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;

export type FlagKind = "boolean" | "string" | "number" | "json";

/** ISO-8601 UTC timestamp string. */
export type IsoTimestamp = string;

// ---------------------------------------------------------------------------
// Evaluation context — the entity a flag is evaluated against
// ---------------------------------------------------------------------------

/**
 * The subject of an evaluation (LaunchDarkly calls this a "context"/"user").
 * `key` is the stable identifier used for sticky percentage bucketing.
 */
export interface EvalContext {
  key: string;
  kind?: string; // e.g. "user", "device", "org"
  anonymous?: boolean;
  attributes?: Record<string, JsonValue>;
}

// ---------------------------------------------------------------------------
// Targeting model
// ---------------------------------------------------------------------------

export type ClauseOp =
  | "in"
  | "notIn"
  | "equals"
  | "notEquals"
  | "contains"
  | "startsWith"
  | "endsWith"
  | "greaterThan"
  | "lessThan"
  | "greaterThanOrEqual"
  | "lessThanOrEqual"
  | "regexMatch"
  | "segmentMatch"
  // Semantic-version comparisons (e.g. app version "2.4.1").
  | "semVerEqual"
  | "semVerGreaterThan"
  | "semVerLessThan";

/** A single predicate: `attribute <op> values`. */
export interface Clause {
  attribute: string; // dotted path into EvalContext, e.g. "attributes.country" or "key"
  op: ClauseOp;
  values: JsonValue[];
  negate?: boolean;
}

/** A weighted slice of traffic pointing at a variation index. */
export interface RolloutBucket {
  variation: number; // index into Flag.variations
  weight: number; // 0..100000 (hundred-thousandths of a percent for precision)
}

/** How a rule/fallthrough resolves: either a fixed variation or a rollout. */
export interface VariationOrRollout {
  variation?: number; // index into Flag.variations
  rollout?: {
    // attribute whose value seeds the bucket hash (defaults to context.key)
    bucketBy?: string;
    buckets: RolloutBucket[];
  };
}

/** A targeting rule: all clauses must match (AND), then serve. */
export interface TargetingRule {
  id: string;
  description?: string;
  clauses: Clause[];
  serve: VariationOrRollout;
}

/** Individual targets: map specific context keys straight to a variation. */
export interface IndividualTarget {
  variation: number;
  keys: string[];
}

// ---------------------------------------------------------------------------
// Flag (definition, env-independent) + FlagConfig (per-environment state)
// ---------------------------------------------------------------------------

export interface Variation {
  value: FlagValue;
  name?: string;
  description?: string;
}

/** The flag DEFINITION. Exists once per project, shared across environments. */
export interface Flag {
  orgId: OrgId;
  projectId: ProjectId;
  key: FlagKey;
  kind: FlagKind;
  name: string;
  description?: string;
  variations: Variation[];
  tags: string[];
  temporary: boolean;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  archivedAt?: IsoTimestamp;
}

/**
 * The per-ENVIRONMENT state of a flag. This is the hot document the gateway
 * watches and SDKs consume. Toggling `on` here flips the flag in that env only.
 */
export interface FlagConfig {
  orgId: OrgId;
  projectId: ProjectId;
  envId: EnvId;
  flagKey: FlagKey;
  on: boolean;
  targets: IndividualTarget[];
  rules: TargetingRule[];
  /** Served when `on` is true and nothing else matched. */
  fallthrough: VariationOrRollout;
  /** Served when `on` is false. Index into Flag.variations. */
  offVariation: number;
  /** Monotonic version, bumped on every change — used for SDK freshness. */
  version: number;
  updatedAt: IsoTimestamp;
}

export interface Segment {
  orgId: OrgId;
  projectId: ProjectId;
  key: SegmentKey;
  name: string;
  description?: string;
  /** Context keys explicitly in / out of the segment. */
  included: string[];
  excluded: string[];
  /** Rule-based membership (any rule matches = included, unless excluded). */
  rules: TargetingRule[];
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ---------------------------------------------------------------------------
// Evaluation result
// ---------------------------------------------------------------------------

export type EvalReason =
  | { kind: "OFF" }
  | { kind: "TARGET_MATCH" }
  | { kind: "RULE_MATCH"; ruleId: string; ruleIndex: number }
  | { kind: "FALLTHROUGH" }
  | { kind: "ERROR"; error: EvalErrorKind };

export type EvalErrorKind =
  | "FLAG_NOT_FOUND"
  | "MALFORMED_FLAG"
  | "WRONG_KIND"
  | "USER_NOT_SPECIFIED";

export interface EvalResult {
  value: FlagValue;
  /** Index of the resolved variation, or null on error (default used). */
  variationIndex: number | null;
  reason: EvalReason;
}

// ---------------------------------------------------------------------------
// Wire protocol — what SDKs speak to the gateway (NEVER firebase directly)
// ---------------------------------------------------------------------------

/**
 * A snapshot of every flag's evaluable config for one environment. The gateway
 * assembles this from whatever backend is behind it (Firestore now, Postgres
 * later); SDKs only ever see this shape.
 */
export interface EnvFlagSnapshot {
  envId: EnvId;
  /** Flag definitions keyed by flag key (variations, kind). */
  flags: Record<FlagKey, Pick<Flag, "key" | "kind" | "variations">>;
  /** Per-env configs keyed by flag key. */
  configs: Record<FlagKey, FlagConfig>;
  /** Segments referenced by rules, keyed by segment key. */
  segments: Record<SegmentKey, Segment>;
  /** Highest config version in this snapshot — used for delta/catch-up. */
  version: number;
}

/** Server-sent events the gateway streams over `GET /v1/stream`. */
export type StreamEvent =
  | { type: "put"; data: EnvFlagSnapshot } // full snapshot (on connect / resync)
  | { type: "patch"; data: { flagKey: FlagKey; config: FlagConfig } } // single flag changed
  | { type: "ping"; data: { at: IsoTimestamp } }; // keep-alive

/** Body of `POST /v1/eval` (server-side SDKs that evaluate remotely). */
export interface EvalRequest {
  flagKey: FlagKey;
  context: EvalContext;
  defaultValue: FlagValue;
}

export interface EvalResponse extends EvalResult {}

// ---------------------------------------------------------------------------
// Evaluation events — SDKs report these to the gateway for flag insights
// ---------------------------------------------------------------------------

/** A single flag evaluation, reported by an SDK. */
export interface EvalEvent {
  flagKey: FlagKey;
  variationIndex: number | null;
  reasonKind: string; // OFF | TARGET_MATCH | RULE_MATCH | FALLTHROUGH | ERROR
  contextKey: string;
  at: IsoTimestamp;
}

/** Body of `POST /v1/events`. */
export interface EventBatch {
  events: EvalEvent[];
}

// ---------------------------------------------------------------------------
// Access & tenancy
// ---------------------------------------------------------------------------

export type Role = "owner" | "admin" | "writer" | "reader";

export interface Principal {
  userId: UserId;
  orgId: OrgId;
  role: Role;
  email?: string;
}

export type SdkKeyType = "server" | "client";
