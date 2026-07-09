/**
 * Service ports — cross-cutting infrastructure the domain depends on but must
 * not be coupled to. Firestore/Firebase implements them now; AWS equivalents
 * (Cognito, Postgres, Redis) implement the same interfaces later.
 */
import type {
  EnvId,
  FlagConfig,
  FlagKey,
  IsoTimestamp,
  OrgId,
  Principal,
} from "@launchsoftly/types";

/** Verifies a bearer token into a tenant-scoped principal. */
export interface AuthService {
  verify(token: string): Promise<Principal>;
}

/** Append-only audit trail for every state-changing action. */
export interface AuditEvent {
  orgId: OrgId;
  actorId: string;
  /** The actor's email captured at action time, so the log stays readable even
   *  after the member is removed. Absent for system actions and legacy events. */
  actorEmail?: string;
  action: string; // e.g. "flag.toggle", "flag.create"
  targetType: string; // e.g. "flag", "segment"
  targetId: string;
  before?: unknown;
  after?: unknown;
  at: IsoTimestamp;
}

/**
 * Identity fields for an audit event's actor. Captures the email at action time
 * (when known) so the trail survives member removal. Spread into an audit event:
 * `deps.audit.append({ orgId, ...actorFields(principal), action, ... })`.
 */
export function actorFields(principal: Principal): { actorId: string; actorEmail?: string } {
  return {
    actorId: principal.userId,
    ...(principal.email ? { actorEmail: principal.email } : {}),
  };
}

export interface AuditLog {
  append(event: AuditEvent): Promise<void>;
}

/**
 * Real-time flag delivery port. The gateway subscribes here and fans out to
 * SDKs over SSE. Firestore adapter uses onSnapshot; Postgres adapter will use
 * Redis pub/sub — the gateway never knows which.
 */
export interface FlagStream {
  /** Emits whenever any FlagConfig in the env changes. Returns an unsubscribe. */
  subscribe(
    orgId: OrgId,
    envId: EnvId,
    onChange: (change: FlagConfigChange) => void,
  ): Unsubscribe;
}

export interface FlagConfigChange {
  flagKey: FlagKey;
  config: FlagConfig;
}

export type Unsubscribe = () => void;

/** Injectable clock so use-cases and tests are deterministic. */
export interface Clock {
  now(): IsoTimestamp;
}

/** Injectable id generation (UUID v7 in production adapters). */
export interface IdGenerator {
  newId(): string;
}

/**
 * One-way hashing for SDK keys. Kept as a port so the core stays free of a
 * crypto runtime; the adapter implements it with sha256. The gateway hashes
 * presented keys the same way, so lookups match.
 */
export interface Hasher {
  sha256(input: string): string;
}
