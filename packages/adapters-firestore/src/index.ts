/**
 * Firestore adapters — the ONLY package that imports firebase. Everything else
 * depends on the ports in @launchsoftly/core. Swapping to Postgres later means
 * writing a sibling package with the same exports; no caller changes.
 */
import { createHash, randomUUID } from "node:crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import type {
  EnvFlagSnapshot,
  Flag,
  FlagConfig,
  Principal,
  Segment,
} from "@launchsoftly/types";
import type {
  AuditEvent,
  AuditLog,
  AuthService,
  ChangeRequest,
  ChangeRequestRepository,
  Clock,
  Environment,
  EnvRepository,
  FlagConfigChange,
  FlagRepository,
  FlagStream,
  FlagInsights,
  FlagInsightsDelta,
  Hasher,
  IdGenerator,
  InsightsRepository,
  Invitation,
  InvitationRepository,
  MemberRepository,
  Membership,
  OrgRepository,
  Organization,
  Project,
  ProjectRepository,
  SdkKeyRecord,
  SdkKeyRepository,
  SegmentRepository,
  Unsubscribe,
  UseCaseDeps,
} from "@launchsoftly/core";
import { DomainError } from "@launchsoftly/core";

// --- doc id helpers (composite, tenant-scoped) ----------------------------

const flagId = (o: string, p: string, k: string) => `${o}__${p}__${k}`;
const configId = (o: string, e: string, k: string) => `${o}__${e}__${k}`;
const segId = (o: string, p: string, k: string) => `${o}__${p}__${k}`;
const memberId = (o: string, u: string) => `${o}__${u}`;

/** Firestore rejects `undefined`; this drops undefined fields deeply. */
function clean<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

// --- app bootstrap --------------------------------------------------------

export interface FirestoreConfig {
  projectId: string;
  /** Set when talking to the Firestore emulator, e.g. "127.0.0.1:8080". */
  emulatorHost?: string;
  /** Set when talking to the Auth emulator, e.g. "127.0.0.1:9099". */
  authEmulatorHost?: string;
}

function ensureApp(cfg: FirestoreConfig): void {
  if (cfg.emulatorHost) {
    process.env["FIRESTORE_EMULATOR_HOST"] = cfg.emulatorHost;
  }
  if (cfg.authEmulatorHost) {
    process.env["FIREBASE_AUTH_EMULATOR_HOST"] = cfg.authEmulatorHost;
  }
  if (getApps().length === 0) {
    initializeApp({ projectId: cfg.projectId });
  }
}

export function initFirestore(cfg: FirestoreConfig): Firestore {
  ensureApp(cfg);
  return getFirestore();
}

export function initAuth(cfg: FirestoreConfig): Auth {
  ensureApp(cfg);
  return getAuth();
}

// --- repositories ---------------------------------------------------------

class FsOrgRepository implements OrgRepository {
  constructor(private db: Firestore) {}
  async get(orgId: string) {
    const s = await this.db.collection("organizations").doc(orgId).get();
    return s.exists ? (s.data() as Organization) : null;
  }
  async create(org: Organization) {
    await this.db.collection("organizations").doc(org.id).set(clean(org));
  }
}

class FsProjectRepository implements ProjectRepository {
  constructor(private db: Firestore) {}
  async get(orgId: string, projectId: string) {
    const s = await this.db.collection("projects").doc(projectId).get();
    const d = s.exists ? (s.data() as Project) : null;
    return d && d.orgId === orgId ? d : null;
  }
  async listByOrg(orgId: string) {
    const q = await this.db.collection("projects").where("orgId", "==", orgId).get();
    return q.docs.map((d) => d.data() as Project);
  }
  async create(project: Project) {
    await this.db.collection("projects").doc(project.id).set(clean(project));
  }
  async update(project: Project) {
    await this.db.collection("projects").doc(project.id).set(clean(project));
  }
  async remove(_orgId: string, projectId: string) {
    await this.db.collection("projects").doc(projectId).delete();
  }
}

class FsEnvRepository implements EnvRepository {
  constructor(private db: Firestore) {}
  async get(orgId: string, envId: string) {
    const s = await this.db.collection("environments").doc(envId).get();
    const d = s.exists ? (s.data() as Environment) : null;
    return d && d.orgId === orgId ? d : null;
  }
  async listByProject(orgId: string, projectId: string) {
    const q = await this.db
      .collection("environments")
      .where("orgId", "==", orgId)
      .where("projectId", "==", projectId)
      .get();
    return q.docs.map((d) => d.data() as Environment);
  }
  async create(env: Environment) {
    await this.db.collection("environments").doc(env.id).set(clean(env));
  }
  async update(env: Environment) {
    await this.db.collection("environments").doc(env.id).set(clean(env));
  }
  async remove(_orgId: string, envId: string) {
    await this.db.collection("environments").doc(envId).delete();
  }
}

class FsChangeRequestRepository implements ChangeRequestRepository {
  constructor(private db: Firestore) {}
  async create(cr: ChangeRequest) {
    await this.db.collection("changeRequests").doc(cr.id).set(clean(cr));
  }
  async get(id: string) {
    const s = await this.db.collection("changeRequests").doc(id).get();
    return s.exists ? (s.data() as ChangeRequest) : null;
  }
  async listByOrg(orgId: string) {
    const q = await this.db.collection("changeRequests").where("orgId", "==", orgId).get();
    return q.docs.map((d) => d.data() as ChangeRequest);
  }
  async listDueByOrg(orgId: string, now: string) {
    // Filter scheduledFor in memory to avoid a composite index requirement.
    const q = await this.db
      .collection("changeRequests")
      .where("orgId", "==", orgId)
      .where("status", "==", "scheduled")
      .get();
    return q.docs
      .map((d) => d.data() as ChangeRequest)
      .filter((cr) => !!cr.scheduledFor && cr.scheduledFor <= now);
  }
  async listAllDue(now: string) {
    const q = await this.db.collection("changeRequests").where("status", "==", "scheduled").get();
    return q.docs
      .map((d) => d.data() as ChangeRequest)
      .filter((cr) => !!cr.scheduledFor && cr.scheduledFor <= now);
  }
  async update(cr: ChangeRequest) {
    await this.db.collection("changeRequests").doc(cr.id).set(clean(cr));
  }
}

class FsFlagRepository implements FlagRepository {
  constructor(private db: Firestore) {}

  async getFlag(orgId: string, projectId: string, key: string) {
    const s = await this.db.collection("flags").doc(flagId(orgId, projectId, key)).get();
    return s.exists ? (s.data() as Flag) : null;
  }
  async listFlags(orgId: string, projectId: string) {
    const q = await this.db
      .collection("flags")
      .where("orgId", "==", orgId)
      .where("projectId", "==", projectId)
      .get();
    return q.docs.map((d) => d.data() as Flag);
  }
  async upsertFlag(flag: Flag) {
    await this.db
      .collection("flags")
      .doc(flagId(flag.orgId, flag.projectId, flag.key))
      .set(clean(flag));
  }
  async removeFlag(orgId: string, projectId: string, key: string) {
    await this.db.collection("flags").doc(flagId(orgId, projectId, key)).delete();
  }

  async getConfig(orgId: string, envId: string, key: string) {
    const s = await this.db.collection("flagConfigs").doc(configId(orgId, envId, key)).get();
    return s.exists ? (s.data() as FlagConfig) : null;
  }
  async setConfig(config: FlagConfig) {
    await this.db
      .collection("flagConfigs")
      .doc(configId(config.orgId, config.envId, config.flagKey))
      .set(clean(config));
  }
  async removeConfig(orgId: string, envId: string, key: string) {
    await this.db.collection("flagConfigs").doc(configId(orgId, envId, key)).delete();
  }

  async getEnvSnapshot(orgId: string, envId: string): Promise<EnvFlagSnapshot> {
    const env = await this.db.collection("environments").doc(envId).get();
    const projectId = (env.data() as Environment | undefined)?.projectId ?? "";

    const [cfgSnap, flagSnap, segSnap] = await Promise.all([
      this.db.collection("flagConfigs").where("orgId", "==", orgId).where("envId", "==", envId).get(),
      this.db.collection("flags").where("orgId", "==", orgId).where("projectId", "==", projectId).get(),
      this.db.collection("segments").where("orgId", "==", orgId).where("projectId", "==", projectId).get(),
    ]);

    const configs: EnvFlagSnapshot["configs"] = {};
    let version = 0;
    for (const d of cfgSnap.docs) {
      const c = d.data() as FlagConfig;
      configs[c.flagKey] = c;
      version = Math.max(version, c.version);
    }
    const flags: EnvFlagSnapshot["flags"] = {};
    for (const d of flagSnap.docs) {
      const f = d.data() as Flag;
      flags[f.key] = { key: f.key, kind: f.kind, variations: f.variations };
    }
    const segments: EnvFlagSnapshot["segments"] = {};
    for (const d of segSnap.docs) {
      const seg = d.data() as Segment;
      segments[seg.key] = seg;
    }
    return { envId, flags, configs, segments, version };
  }
}

class FsSegmentRepository implements SegmentRepository {
  constructor(private db: Firestore) {}
  async get(orgId: string, projectId: string, key: string) {
    const s = await this.db.collection("segments").doc(segId(orgId, projectId, key)).get();
    return s.exists ? (s.data() as Segment) : null;
  }
  async listByProject(orgId: string, projectId: string) {
    const q = await this.db
      .collection("segments")
      .where("orgId", "==", orgId)
      .where("projectId", "==", projectId)
      .get();
    return q.docs.map((d) => d.data() as Segment);
  }
  async upsert(segment: Segment) {
    await this.db
      .collection("segments")
      .doc(segId(segment.orgId, segment.projectId, segment.key))
      .set(clean(segment));
  }
  async remove(orgId: string, projectId: string, key: string) {
    await this.db.collection("segments").doc(segId(orgId, projectId, key)).delete();
  }
}

class FsMemberRepository implements MemberRepository {
  constructor(private db: Firestore) {}
  async get(orgId: string, userId: string) {
    const s = await this.db.collection("members").doc(memberId(orgId, userId)).get();
    return s.exists ? (s.data() as Membership) : null;
  }
  async listByOrg(orgId: string) {
    const q = await this.db.collection("members").where("orgId", "==", orgId).get();
    return q.docs.map((d) => d.data() as Membership);
  }
  async findByUserId(userId: string) {
    const q = await this.db.collection("members").where("userId", "==", userId).get();
    return q.docs.map((d) => d.data() as Membership);
  }
  async upsert(member: Membership) {
    await this.db
      .collection("members")
      .doc(memberId(member.orgId, member.userId))
      .set(clean(member));
  }
  async remove(orgId: string, userId: string) {
    await this.db.collection("members").doc(memberId(orgId, userId)).delete();
  }
}

class FsInvitationRepository implements InvitationRepository {
  constructor(private db: Firestore) {}
  async create(invitation: Invitation) {
    await this.db.collection("invitations").doc(invitation.id).set(clean(invitation));
  }
  async get(id: string) {
    const s = await this.db.collection("invitations").doc(id).get();
    return s.exists ? (s.data() as Invitation) : null;
  }
  async listByOrg(orgId: string) {
    const q = await this.db.collection("invitations").where("orgId", "==", orgId).get();
    return q.docs.map((d) => d.data() as Invitation);
  }
  async listPendingByEmail(email: string) {
    const q = await this.db
      .collection("invitations")
      .where("email", "==", email)
      .where("status", "==", "pending")
      .get();
    return q.docs.map((d) => d.data() as Invitation);
  }
  async update(invitation: Invitation) {
    await this.db.collection("invitations").doc(invitation.id).set(clean(invitation));
  }
  async delete(id: string) {
    await this.db.collection("invitations").doc(id).delete();
  }
}

class FsSdkKeyRepository implements SdkKeyRepository {
  constructor(private db: Firestore) {}
  async getByHash(keyHash: string) {
    const s = await this.db.collection("sdkKeys").doc(keyHash).get();
    return s.exists ? (s.data() as SdkKeyRecord) : null;
  }
  async listByEnv(orgId: string, envId: string) {
    const q = await this.db
      .collection("sdkKeys")
      .where("orgId", "==", orgId)
      .where("envId", "==", envId)
      .get();
    return q.docs.map((d) => d.data() as SdkKeyRecord);
  }
  async create(record: SdkKeyRecord) {
    await this.db.collection("sdkKeys").doc(record.keyHash).set(clean(record));
  }
  async remove(keyHash: string) {
    await this.db.collection("sdkKeys").doc(keyHash).delete();
  }
}

// --- services -------------------------------------------------------------

class FsAuditLog implements AuditLog {
  constructor(private db: Firestore) {}
  async append(event: AuditEvent) {
    await this.db.collection("auditLogs").doc(randomUUID()).set(clean(event));
  }
}

/** Real-time delivery via Firestore onSnapshot. The Postgres adapter will back
 *  this with Redis pub/sub; the gateway sees the identical interface. */
class FsFlagStream implements FlagStream {
  constructor(private db: Firestore) {}
  subscribe(
    orgId: string,
    envId: string,
    onChange: (change: FlagConfigChange) => void,
  ): Unsubscribe {
    // We emit every added/modified doc, including the listener's initial read.
    // Patches are idempotent (the SDK keeps the max version), so re-sending the
    // current configs is harmless — and it avoids a race where a change that
    // lands between the gateway's snapshot read and the listener attaching would
    // otherwise be swallowed by skipping the "initial" callback.
    const unsub = this.db
      .collection("flagConfigs")
      .where("orgId", "==", orgId)
      .where("envId", "==", envId)
      .onSnapshot((snap) => {
        for (const change of snap.docChanges()) {
          if (change.type === "added" || change.type === "modified") {
            const config = change.doc.data() as FlagConfig;
            onChange({ flagKey: config.flagKey, config });
          }
        }
      });
    return unsub;
  }
}

/**
 * Verifies a Firebase session cookie and resolves it to a tenant-scoped
 * Principal via the member repository. Fulfils the AuthService port so the rest
 * of the app never depends on Firebase Auth directly.
 */
class FirebaseAuthService implements AuthService {
  constructor(private auth: Auth, private members: MemberRepository) {}
  async verify(sessionCookie: string): Promise<Principal> {
    let uid: string;
    let email: string | undefined;
    try {
      const decoded = await this.auth.verifySessionCookie(sessionCookie, true);
      uid = decoded.uid;
      email = decoded.email;
    } catch {
      throw new DomainError("FORBIDDEN", "Invalid or expired session");
    }
    const memberships = await this.members.findByUserId(uid);
    const membership = memberships[0];
    if (!membership) {
      throw new DomainError("FORBIDDEN", "No organization membership", { uid });
    }
    return {
      userId: uid,
      orgId: membership.orgId,
      role: membership.role,
      ...(email ?? membership.email ? { email: email ?? membership.email } : {}),
    };
  }
}

const insightsId = (o: string, e: string, k: string) => `${o}__${e}__${k}`;

class FsInsightsRepository implements InsightsRepository {
  constructor(private db: Firestore) {}
  async applyDelta(delta: FlagInsightsDelta) {
    const byVariation: Record<string, FirebaseFirestore.FieldValue> = {};
    for (const [k, n] of Object.entries(delta.byVariation)) byVariation[k] = FieldValue.increment(n);
    const byReason: Record<string, FirebaseFirestore.FieldValue> = {};
    for (const [k, n] of Object.entries(delta.byReason)) byReason[k] = FieldValue.increment(n);
    const byDay: Record<string, FirebaseFirestore.FieldValue> = {};
    for (const [k, n] of Object.entries(delta.byDay)) byDay[k] = FieldValue.increment(n);

    // NOTE: cannot use clean() here — it would strip the increment sentinels.
    await this.db
      .collection("flagInsights")
      .doc(insightsId(delta.orgId, delta.envId, delta.flagKey))
      .set(
        {
          orgId: delta.orgId,
          projectId: delta.projectId,
          envId: delta.envId,
          flagKey: delta.flagKey,
          total: FieldValue.increment(delta.total),
          byVariation,
          byReason,
          byDay,
          lastEvaluatedAt: delta.lastEvaluatedAt,
        },
        { merge: true },
      );
  }
  async get(orgId: string, envId: string, flagKey: string) {
    const s = await this.db.collection("flagInsights").doc(insightsId(orgId, envId, flagKey)).get();
    return s.exists ? (s.data() as FlagInsights) : null;
  }
  async listByEnv(orgId: string, envId: string) {
    const q = await this.db
      .collection("flagInsights")
      .where("orgId", "==", orgId)
      .where("envId", "==", envId)
      .get();
    return q.docs.map((d) => d.data() as FlagInsights);
  }
}

const systemClock: Clock = { now: () => new Date().toISOString() };
const uuidGen: IdGenerator = { newId: () => randomUUID() };
const sha256Hasher: Hasher = { sha256: (input) => createHash("sha256").update(input).digest("hex") };

// --- composition helpers --------------------------------------------------

export interface FirestoreServices {
  deps: UseCaseDeps;
  flagStream: FlagStream;
  auth: AuthService;
  /** Admin Auth handle — used by the session route to mint/verify cookies. */
  adminAuth: Auth;
  db: Firestore;
}

/** Builds the full dependency bundle used by the dashboard, gateway and demo. */
export function createFirestoreServices(cfg: FirestoreConfig): FirestoreServices {
  const db = initFirestore(cfg);
  const adminAuth = initAuth(cfg);
  const members = new FsMemberRepository(db);
  const flags = new FsFlagRepository(db);
  const deps: UseCaseDeps = {
    orgs: new FsOrgRepository(db),
    projects: new FsProjectRepository(db),
    envs: new FsEnvRepository(db),
    flags,
    segments: new FsSegmentRepository(db),
    members,
    invitations: new FsInvitationRepository(db),
    sdkKeys: new FsSdkKeyRepository(db),
    changeRequests: new FsChangeRequestRepository(db),
    insights: new FsInsightsRepository(db),
    audit: new FsAuditLog(db),
    clock: systemClock,
    ids: uuidGen,
    hasher: sha256Hasher,
  };
  return {
    deps,
    flagStream: new FsFlagStream(db),
    auth: new FirebaseAuthService(adminAuth, members),
    adminAuth,
    db,
  };
}

export type { Firestore, Auth };
