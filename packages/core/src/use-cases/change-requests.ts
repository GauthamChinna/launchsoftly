import type {
  EnvId,
  FlagKey,
  IndividualTarget,
  Principal,
  TargetingRule,
  VariationOrRollout,
} from "@launchsoftly/types";
import type { ChangeRequest, ProposedChange } from "../ports/index.js";
import { authorize, can } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { conflict, forbidden, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";
import { setTargeting, toggleFlag } from "./flags.js";

export interface ProposeResult {
  applied: boolean;
  changeRequest?: ChangeRequest;
}

/** System actor used to apply changes whose scheduled time has arrived. */
function systemPrincipal(orgId: string): Principal {
  return { userId: "system", orgId, role: "owner" };
}

/** Dispatches an approved change to the underlying apply use-case. */
async function applyChange(deps: UseCaseDeps, actor: Principal, cr: ChangeRequest): Promise<void> {
  if (cr.change.type === "toggle") {
    await toggleFlag(deps, actor, { envId: cr.envId, flagKey: cr.flagKey, on: cr.change.on });
  } else {
    await setTargeting(deps, actor, {
      envId: cr.envId,
      flagKey: cr.flagKey,
      rules: cr.change.rules,
      fallthrough: cr.change.fallthrough,
      offVariation: cr.change.offVariation,
      ...(cr.change.targets ? { targets: cr.change.targets } : {}),
    });
  }
}

async function propose(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId; flagKey: FlagKey; change: ProposedChange; description?: string; scheduledFor?: string },
): Promise<ProposeResult> {
  const env = await deps.envs.get(principal.orgId, input.envId);
  if (!env) throw notFound("Environment", input.envId);

  const now = deps.clock.now();
  const isScheduled = !!input.scheduledFor && input.scheduledFor > now;

  // Ungated + immediate → apply now (current behaviour).
  if (!env.requireApproval && !isScheduled) {
    if (input.change.type === "toggle") {
      await toggleFlag(deps, principal, { envId: input.envId, flagKey: input.flagKey, on: input.change.on });
    } else {
      await setTargeting(deps, principal, {
        envId: input.envId, flagKey: input.flagKey,
        rules: input.change.rules, fallthrough: input.change.fallthrough, offVariation: input.change.offVariation,
        ...(input.change.targets ? { targets: input.change.targets } : {}),
      });
    }
    return { applied: true };
  }

  // Gated → pending review. Ungated but scheduled → straight to "scheduled".
  const status = env.requireApproval ? "pending" : "scheduled";
  const cr: ChangeRequest = {
    id: deps.ids.newId(),
    orgId: principal.orgId,
    projectId: env.projectId,
    envId: input.envId,
    flagKey: input.flagKey,
    change: input.change,
    status,
    ...(isScheduled ? { scheduledFor: input.scheduledFor } : {}),
    ...(input.description ? { description: input.description } : {}),
    requestedBy: principal.userId,
    ...(principal.email ? { requestedByEmail: principal.email } : {}),
    requestedAt: now,
  };
  await deps.changeRequests.create(cr);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal),
    action: isScheduled && status === "scheduled" ? "changeRequest.schedule" : "changeRequest.create",
    targetType: "changeRequest", targetId: input.flagKey,
    after: { type: input.change.type, envId: input.envId, ...(isScheduled ? { scheduledFor: input.scheduledFor } : {}) }, at: now,
  });
  return { applied: false, changeRequest: cr };
}

export async function proposeToggle(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId; flagKey: FlagKey; on: boolean; description?: string; scheduledFor?: string },
): Promise<ProposeResult> {
  authorize(principal, principal.orgId, "flag.toggle");
  return propose(deps, principal, {
    envId: input.envId, flagKey: input.flagKey, change: { type: "toggle", on: input.on },
    ...(input.description ? { description: input.description } : {}),
    ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
  });
}

export async function proposeTargeting(
  deps: UseCaseDeps,
  principal: Principal,
  input: {
    envId: EnvId; flagKey: FlagKey;
    rules: TargetingRule[]; fallthrough: VariationOrRollout; offVariation: number; targets?: IndividualTarget[];
    description?: string; scheduledFor?: string;
  },
): Promise<ProposeResult> {
  authorize(principal, principal.orgId, "flag.write");
  return propose(deps, principal, {
    envId: input.envId, flagKey: input.flagKey,
    change: {
      type: "setTargeting", rules: input.rules, fallthrough: input.fallthrough, offVariation: input.offVariation,
      ...(input.targets ? { targets: input.targets } : {}),
    },
    ...(input.description ? { description: input.description } : {}),
    ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
  });
}

/**
 * Copies a flag's targeting (rules, fallthrough, off variation, individual
 * targets) from one environment into another. Routed through proposeTargeting,
 * so if the target environment is approval-gated the copy becomes a pending
 * change request. The on/off state is intentionally NOT copied — that's an
 * environment-specific safety decision.
 */
export async function copyTargeting(
  deps: UseCaseDeps,
  principal: Principal,
  input: { flagKey: FlagKey; fromEnvId: EnvId; toEnvId: EnvId },
): Promise<ProposeResult> {
  if (input.fromEnvId === input.toEnvId) {
    throw validation("Source and target environments must differ");
  }
  const src = await deps.flags.getConfig(principal.orgId, input.fromEnvId, input.flagKey);
  if (!src) throw notFound("Flag configuration", input.flagKey);

  return proposeTargeting(deps, principal, {
    flagKey: input.flagKey,
    envId: input.toEnvId,
    rules: src.rules,
    fallthrough: src.fallthrough,
    offVariation: src.offVariation,
    targets: src.targets,
  });
}

export async function listChangeRequests(
  deps: UseCaseDeps,
  principal: Principal,
): Promise<ChangeRequest[]> {
  authorize(principal, principal.orgId, "flag.read");
  const all = await deps.changeRequests.listByOrg(principal.orgId);
  return all.sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1));
}

/**
 * Approve or reject a pending change request. Requires the review permission
 * (admin/owner) AND enforces separation of duties: you cannot review your own
 * request. Approving applies the change.
 */
export async function reviewChangeRequest(
  deps: UseCaseDeps,
  principal: Principal,
  input: { id: string; decision: "approve" | "reject"; note?: string },
): Promise<ChangeRequest> {
  authorize(principal, principal.orgId, "changerequest.review");

  const cr = await deps.changeRequests.get(input.id);
  if (!cr || cr.orgId !== principal.orgId) throw notFound("Change request", input.id);
  if (cr.status !== "pending") throw conflict("This change request has already been reviewed");
  if (cr.requestedBy === principal.userId) {
    throw forbidden("You cannot review your own change request");
  }

  const now = deps.clock.now();
  // Approving a scheduled request defers application until its time arrives.
  const deferred = input.decision === "approve" && !!cr.scheduledFor && cr.scheduledFor > now;

  if (input.decision === "approve" && !deferred) {
    await applyChange(deps, principal, cr);
  }

  const reviewed: ChangeRequest = {
    ...cr,
    status: input.decision === "reject" ? "rejected" : deferred ? "scheduled" : "applied",
    reviewedBy: principal.userId,
    ...(principal.email ? { reviewedByEmail: principal.email } : {}),
    reviewedAt: now,
    ...(input.note ? { reviewNote: input.note } : {}),
  };
  await deps.changeRequests.update(reviewed);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal),
    action: input.decision === "approve" ? "changeRequest.approve" : "changeRequest.reject",
    targetType: "changeRequest", targetId: cr.flagKey,
    before: { requestedBy: cr.requestedBy }, after: { status: reviewed.status }, at: now,
  });
  return reviewed;
}

/**
 * Applies scheduled changes whose time has arrived. Meant to be called by a
 * scheduler (cron / Cloud Function) and lazily on dashboard loads. Applies each
 * as the system actor. Returns how many were applied.
 */
async function applyDueList(deps: UseCaseDeps, due: ChangeRequest[], now: string): Promise<number> {
  let applied = 0;
  for (const cr of due) {
    if (cr.status !== "scheduled") continue;
    await applyChange(deps, systemPrincipal(cr.orgId), cr);
    await deps.changeRequests.update({ ...cr, status: "applied", reviewedAt: cr.reviewedAt ?? now });
    await deps.audit.append({
      orgId: cr.orgId, actorId: "system", action: "changeRequest.applyScheduled",
      targetType: "changeRequest", targetId: cr.flagKey, after: { status: "applied" }, at: now,
    });
    applied++;
  }
  return applied;
}

export async function applyDueScheduledChanges(
  deps: UseCaseDeps,
  orgId: string,
  now: string = deps.clock.now(),
): Promise<number> {
  return applyDueList(deps, await deps.changeRequests.listDueByOrg(orgId, now), now);
}

/** Global sweep across every org — for a scheduler/cron. */
export async function applyAllDueScheduledChanges(
  deps: UseCaseDeps,
  now: string = deps.clock.now(),
): Promise<number> {
  return applyDueList(deps, await deps.changeRequests.listAllDue(now), now);
}

/** Cancel a pending or scheduled request. The author may cancel their own; a
 *  reviewer may cancel anyone's. */
export async function cancelChangeRequest(
  deps: UseCaseDeps,
  principal: Principal,
  id: string,
): Promise<void> {
  authorize(principal, principal.orgId, "changerequest.create");
  const cr = await deps.changeRequests.get(id);
  if (!cr || cr.orgId !== principal.orgId) throw notFound("Change request", id);
  if (cr.status !== "pending" && cr.status !== "scheduled") {
    throw conflict("Only pending or scheduled requests can be cancelled");
  }
  if (cr.requestedBy !== principal.userId && !can(principal, "changerequest.review")) {
    throw forbidden("You can only cancel your own requests");
  }
  const now = deps.clock.now();
  await deps.changeRequests.update({
    ...cr, status: "rejected", reviewedBy: principal.userId,
    ...(principal.email ? { reviewedByEmail: principal.email } : {}), reviewedAt: now, reviewNote: "cancelled",
  });
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "changeRequest.cancel",
    targetType: "changeRequest", targetId: cr.flagKey, at: now,
  });
}

/** Toggle whether an environment gates changes behind approval. */
export async function setEnvironmentApproval(
  deps: UseCaseDeps,
  principal: Principal,
  input: { envId: EnvId; requireApproval: boolean },
): Promise<void> {
  authorize(principal, principal.orgId, "env.write");
  const env = await deps.envs.get(principal.orgId, input.envId);
  if (!env) throw notFound("Environment", input.envId);
  await deps.envs.update({ ...env, requireApproval: input.requireApproval, updatedAt: deps.clock.now() });
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "env.setApproval",
    targetType: "environment", targetId: env.key, after: { requireApproval: input.requireApproval }, at: deps.clock.now(),
  });
}
