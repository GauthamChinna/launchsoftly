// Service layer public API. Features and adapters import from here.
export * from "./ports/index.js";
export * from "./domain/errors.js";
export * from "./domain/rbac.js";
export type { UseCaseDeps } from "./use-cases/deps.js";
export {
  createFlag,
  toggleFlag,
  setTargeting,
  listFlags,
  setFlagTags,
  archiveFlag,
  unarchiveFlag,
  type CreateFlagInput,
} from "./use-cases/flags.js";
export { assessStaleness, type Staleness } from "./domain/staleness.js";
export {
  createProject,
  renameProject,
  deleteProject,
  listAccessibleProjects,
  assignMemberProjects,
  canAccessProject,
  DEFAULT_ENVIRONMENTS,
} from "./use-cases/projects.js";
export {
  listEnvironments,
  createEnvironment,
  renameEnvironment,
  removeEnvironment,
} from "./use-cases/environments.js";
export { evaluateFlag } from "./use-cases/evaluate.js";
export {
  listMembers,
  listInvitations,
  inviteMember,
  revokeInvitation,
  acceptInvitationsForUser,
  changeMemberRole,
  removeMember,
} from "./use-cases/members.js";
export {
  listSdkKeys,
  createSdkKey,
  revokeSdkKey,
  type SdkKeyView,
  type CreatedSdkKey,
} from "./use-cases/sdk-keys.js";
export {
  listSegments,
  getSegment,
  createSegment,
  updateSegment,
  deleteSegment,
} from "./use-cases/segments.js";
export {
  proposeToggle,
  proposeTargeting,
  listChangeRequests,
  reviewChangeRequest,
  copyTargeting,
  applyDueScheduledChanges,
  applyAllDueScheduledChanges,
  cancelChangeRequest,
  setEnvironmentApproval,
  type ProposeResult,
} from "./use-cases/change-requests.js";
export {
  recordEvaluations,
  getFlagInsights,
  listInsights,
} from "./use-cases/insights.js";
