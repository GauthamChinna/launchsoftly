import type { Principal, ProjectId, Segment, SegmentKey, TargetingRule } from "@launchsoftly/types";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { alreadyExists, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

const KEY_RE = /^[a-z0-9][a-z0-9-_.]{0,63}$/;

export async function listSegments(
  deps: UseCaseDeps,
  principal: Principal,
  projectId: ProjectId,
): Promise<Segment[]> {
  authorize(principal, principal.orgId, "flag.read");
  const segments = await deps.segments.listByProject(principal.orgId, projectId);
  return segments.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSegment(
  deps: UseCaseDeps,
  principal: Principal,
  projectId: ProjectId,
  key: SegmentKey,
): Promise<Segment | null> {
  authorize(principal, principal.orgId, "flag.read");
  return deps.segments.get(principal.orgId, projectId, key);
}

export async function createSegment(
  deps: UseCaseDeps,
  principal: Principal,
  input: { projectId: ProjectId; key: SegmentKey; name: string; description?: string },
): Promise<Segment> {
  authorize(principal, principal.orgId, "segment.write");
  if (!KEY_RE.test(input.key)) {
    throw validation("Invalid segment key", { key: input.key, pattern: KEY_RE.source });
  }
  const existing = await deps.segments.get(principal.orgId, input.projectId, input.key);
  if (existing) throw alreadyExists("Segment", input.key);

  const now = deps.clock.now();
  const segment: Segment = {
    orgId: principal.orgId,
    projectId: input.projectId,
    key: input.key,
    name: input.name.trim(),
    ...(input.description ? { description: input.description } : {}),
    included: [],
    excluded: [],
    rules: [],
    createdAt: now,
    updatedAt: now,
  };
  await deps.segments.upsert(segment);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "segment.create",
    targetType: "segment", targetId: input.key, after: { name: segment.name }, at: now,
  });
  return segment;
}

/** Patch a segment's membership lists / rules / metadata. */
export async function updateSegment(
  deps: UseCaseDeps,
  principal: Principal,
  input: {
    projectId: ProjectId;
    key: SegmentKey;
    name?: string;
    description?: string;
    included?: string[];
    excluded?: string[];
    rules?: TargetingRule[];
  },
): Promise<Segment> {
  authorize(principal, principal.orgId, "segment.write");
  const current = await deps.segments.get(principal.orgId, input.projectId, input.key);
  if (!current) throw notFound("Segment", input.key);

  const now = deps.clock.now();
  const next: Segment = {
    ...current,
    name: input.name?.trim() ?? current.name,
    // De-dupe membership lists.
    included: input.included ? [...new Set(input.included)] : current.included,
    excluded: input.excluded ? [...new Set(input.excluded)] : current.excluded,
    rules: input.rules ?? current.rules,
    updatedAt: now,
  };
  if (input.description !== undefined) next.description = input.description;
  await deps.segments.upsert(next);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "segment.update",
    targetType: "segment", targetId: input.key,
    before: { included: current.included.length, excluded: current.excluded.length },
    after: { included: next.included.length, excluded: next.excluded.length }, at: now,
  });
  return next;
}

export async function deleteSegment(
  deps: UseCaseDeps,
  principal: Principal,
  projectId: ProjectId,
  key: SegmentKey,
): Promise<void> {
  authorize(principal, principal.orgId, "segment.write");
  const current = await deps.segments.get(principal.orgId, projectId, key);
  if (!current) throw notFound("Segment", key);
  await deps.segments.remove(principal.orgId, projectId, key);
  await deps.audit.append({
    orgId: principal.orgId, ...actorFields(principal), action: "segment.delete",
    targetType: "segment", targetId: key, before: { name: current.name }, at: deps.clock.now(),
  });
}
