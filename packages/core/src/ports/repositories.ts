/**
 * Repository ports — the persistence contracts the domain depends on.
 *
 * These interfaces are storage-agnostic on purpose. `adapters-firestore`
 * implements them today; `adapters-postgres` will implement the identical
 * shapes when we move to AWS. No use-case imports a concrete adapter — the
 * composition root wires one in.
 */
import type {
  EnvId,
  EnvFlagSnapshot,
  Flag,
  FlagConfig,
  FlagKey,
  IndividualTarget,
  OrgId,
  ProjectId,
  Role,
  Segment,
  SegmentKey,
  SdkKeyType,
  TargetingRule,
  UserId,
  VariationOrRollout,
} from "@launchsoftly/types";

export interface Organization {
  id: OrgId;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: ProjectId;
  orgId: OrgId;
  key: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Environment {
  id: EnvId;
  orgId: OrgId;
  projectId: ProjectId;
  key: string; // e.g. "production", "staging"
  name: string;
  color?: string;
  /** When true, flag changes here become change requests requiring review. */
  requireApproval?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A proposed, not-yet-applied mutation to a flag config in an environment. */
export type ProposedChange =
  | { type: "toggle"; on: boolean }
  | {
      type: "setTargeting";
      rules: TargetingRule[];
      fallthrough: VariationOrRollout;
      offVariation: number;
      targets?: IndividualTarget[];
    };

// "scheduled" = approved (or ungated) but waiting for its scheduledFor time.
export type ChangeRequestStatus = "pending" | "scheduled" | "applied" | "rejected";

export interface ChangeRequest {
  id: string;
  orgId: OrgId;
  projectId: ProjectId;
  envId: EnvId;
  flagKey: FlagKey;
  change: ProposedChange;
  status: ChangeRequestStatus;
  /** When set, the change is applied at/after this time rather than immediately. */
  scheduledFor?: string;
  description?: string;
  requestedBy: UserId;
  requestedByEmail?: string;
  requestedAt: string;
  reviewedBy?: UserId;
  reviewedByEmail?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface Membership {
  orgId: OrgId;
  userId: UserId;
  role: Role;
  email?: string;
  /** For writer/reader: the projects they may access. owner/admin access all,
   *  so this is ignored for them. Empty/undefined for a restricted role means
   *  no project access yet. */
  projectIds?: ProjectId[];
  createdAt: string;
}

export type InvitationStatus = "pending" | "accepted" | "revoked";

export interface Invitation {
  id: string;
  orgId: OrgId;
  email: string; // stored lowercased for case-insensitive matching
  role: Role;
  invitedBy: UserId;
  status: InvitationStatus;
  createdAt: string;
  acceptedAt?: string;
  acceptedBy?: UserId;
}

export interface SdkKeyRecord {
  keyHash: string; // sha256 of the plaintext — used for gateway auth lookup
  orgId: OrgId;
  projectId: ProjectId;
  envId: EnvId;
  type: SdkKeyType;
  name: string;
  /** Display hint, e.g. "csdk-prod-a1b2…f9". Safe to show. */
  maskedKey: string;
  /** Full plaintext, stored ONLY for client (public) keys so they're
   *  retrievable. Never stored for server (secret) keys. */
  clientKey?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface OrgRepository {
  get(orgId: OrgId): Promise<Organization | null>;
  create(org: Organization): Promise<void>;
}

export interface ProjectRepository {
  get(orgId: OrgId, projectId: ProjectId): Promise<Project | null>;
  listByOrg(orgId: OrgId): Promise<Project[]>;
  create(project: Project): Promise<void>;
  update(project: Project): Promise<void>;
  remove(orgId: OrgId, projectId: ProjectId): Promise<void>;
}

export interface EnvRepository {
  get(orgId: OrgId, envId: EnvId): Promise<Environment | null>;
  listByProject(orgId: OrgId, projectId: ProjectId): Promise<Environment[]>;
  create(env: Environment): Promise<void>;
  update(env: Environment): Promise<void>;
  remove(orgId: OrgId, envId: EnvId): Promise<void>;
}

/** Aggregated evaluation counts for a flag in an environment. */
export interface FlagInsights {
  orgId: OrgId;
  projectId: ProjectId;
  envId: EnvId;
  flagKey: FlagKey;
  total: number;
  byVariation: Record<string, number>; // variation index → count
  byReason: Record<string, number>; // reason kind → count
  byDay: Record<string, number>; // day (YYYY-MM-DD, UTC) → count, for trend charts
  lastEvaluatedAt: string;
}

/** A batch of increments to apply to a flag's insights. */
export interface FlagInsightsDelta {
  orgId: OrgId;
  projectId: ProjectId;
  envId: EnvId;
  flagKey: FlagKey;
  total: number;
  byVariation: Record<string, number>;
  byReason: Record<string, number>;
  byDay: Record<string, number>;
  lastEvaluatedAt: string;
}

export interface InsightsRepository {
  /** Atomically add the delta's counts to the flag's stored insights. */
  applyDelta(delta: FlagInsightsDelta): Promise<void>;
  get(orgId: OrgId, envId: EnvId, flagKey: FlagKey): Promise<FlagInsights | null>;
  listByEnv(orgId: OrgId, envId: EnvId): Promise<FlagInsights[]>;
}

export interface ChangeRequestRepository {
  create(cr: ChangeRequest): Promise<void>;
  get(id: string): Promise<ChangeRequest | null>;
  listByOrg(orgId: OrgId): Promise<ChangeRequest[]>;
  /** Scheduled requests whose time has arrived (status "scheduled", scheduledFor ≤ now). */
  listDueByOrg(orgId: OrgId, now: string): Promise<ChangeRequest[]>;
  /** Same, but across all orgs — for a global scheduler/cron sweep. */
  listAllDue(now: string): Promise<ChangeRequest[]>;
  update(cr: ChangeRequest): Promise<void>;
}

export interface FlagRepository {
  getFlag(orgId: OrgId, projectId: ProjectId, key: FlagKey): Promise<Flag | null>;
  listFlags(orgId: OrgId, projectId: ProjectId): Promise<Flag[]>;
  upsertFlag(flag: Flag): Promise<void>;
  removeFlag(orgId: OrgId, projectId: ProjectId, key: FlagKey): Promise<void>;

  getConfig(orgId: OrgId, envId: EnvId, key: FlagKey): Promise<FlagConfig | null>;
  setConfig(config: FlagConfig): Promise<void>;
  removeConfig(orgId: OrgId, envId: EnvId, key: FlagKey): Promise<void>;

  /** Assemble the full evaluable snapshot the gateway serves to SDKs. */
  getEnvSnapshot(orgId: OrgId, envId: EnvId): Promise<EnvFlagSnapshot>;
}

export interface SegmentRepository {
  get(orgId: OrgId, projectId: ProjectId, key: SegmentKey): Promise<Segment | null>;
  listByProject(orgId: OrgId, projectId: ProjectId): Promise<Segment[]>;
  upsert(segment: Segment): Promise<void>;
  remove(orgId: OrgId, projectId: ProjectId, key: SegmentKey): Promise<void>;
}

export interface MemberRepository {
  get(orgId: OrgId, userId: UserId): Promise<Membership | null>;
  listByOrg(orgId: OrgId): Promise<Membership[]>;
  /** All memberships for a user across orgs — used to resolve a login → tenant. */
  findByUserId(userId: UserId): Promise<Membership[]>;
  upsert(member: Membership): Promise<void>;
  remove(orgId: OrgId, userId: UserId): Promise<void>;
}

export interface SdkKeyRepository {
  getByHash(keyHash: string): Promise<SdkKeyRecord | null>;
  listByEnv(orgId: OrgId, envId: EnvId): Promise<SdkKeyRecord[]>;
  create(record: SdkKeyRecord): Promise<void>;
  remove(keyHash: string): Promise<void>;
}

export interface InvitationRepository {
  create(invitation: Invitation): Promise<void>;
  get(id: string): Promise<Invitation | null>;
  listByOrg(orgId: OrgId): Promise<Invitation[]>;
  /** Pending invitations addressed to an email, across orgs (for auto-accept). */
  listPendingByEmail(email: string): Promise<Invitation[]>;
  update(invitation: Invitation): Promise<void>;
  delete(id: string): Promise<void>;
}
