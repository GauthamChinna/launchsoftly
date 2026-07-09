import type {
  AuditLog,
  ChangeRequestRepository,
  Clock,
  EnvRepository,
  FlagRepository,
  Hasher,
  IdGenerator,
  InsightsRepository,
  InvitationRepository,
  MemberRepository,
  OrgRepository,
  ProjectRepository,
  SdkKeyRepository,
  SegmentRepository,
} from "../ports/index.js";

/**
 * The dependency bundle every use-case receives. The composition root builds
 * this once (with Firestore adapters today) and passes it down. Swapping
 * backends means constructing this object from different adapters — nothing in
 * the use-cases changes.
 */
export interface UseCaseDeps {
  orgs: OrgRepository;
  projects: ProjectRepository;
  envs: EnvRepository;
  flags: FlagRepository;
  segments: SegmentRepository;
  members: MemberRepository;
  invitations: InvitationRepository;
  sdkKeys: SdkKeyRepository;
  changeRequests: ChangeRequestRepository;
  insights: InsightsRepository;
  audit: AuditLog;
  clock: Clock;
  ids: IdGenerator;
  hasher: Hasher;
}
