import type { Principal, Role } from "@launchsoftly/types";
import type { Invitation, Membership } from "../ports/index.js";
import { authorize } from "../domain/rbac.js";
import { actorFields } from "../ports/index.js";
import { conflict, forbidden, notFound, validation } from "../domain/errors.js";
import type { UseCaseDeps } from "./deps.js";

/** Roles that can be assigned via an invitation or role change (not owner). */
const ASSIGNABLE: Role[] = ["admin", "writer", "reader"];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const normalizeEmail = (e: string) => e.trim().toLowerCase();

export async function listMembers(
  deps: UseCaseDeps,
  principal: Principal,
): Promise<Membership[]> {
  authorize(principal, principal.orgId, "member.read");
  return deps.members.listByOrg(principal.orgId);
}

export async function listInvitations(
  deps: UseCaseDeps,
  principal: Principal,
): Promise<Invitation[]> {
  authorize(principal, principal.orgId, "member.read");
  const all = await deps.invitations.listByOrg(principal.orgId);
  return all.filter((i) => i.status === "pending");
}

/** Invite an email to the current org with a role. Auto-accepted on their login. */
export async function inviteMember(
  deps: UseCaseDeps,
  principal: Principal,
  input: { email: string; role: Role },
): Promise<Invitation> {
  authorize(principal, principal.orgId, "member.write");

  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email)) throw validation("Invalid email address", { email });
  if (!ASSIGNABLE.includes(input.role)) {
    throw validation("Role must be admin, writer or reader", { role: input.role });
  }

  // Already a member?
  const members = await deps.members.listByOrg(principal.orgId);
  if (members.some((m) => m.email && normalizeEmail(m.email) === email)) {
    throw conflict("That person is already a member");
  }
  // Already invited (pending)?
  const existing = await deps.invitations.listByOrg(principal.orgId);
  if (existing.some((i) => i.status === "pending" && normalizeEmail(i.email) === email)) {
    throw conflict("An invitation is already pending for that email");
  }

  const now = deps.clock.now();
  const invitation: Invitation = {
    id: deps.ids.newId(),
    orgId: principal.orgId,
    email,
    role: input.role,
    invitedBy: principal.userId,
    status: "pending",
    createdAt: now,
  };
  await deps.invitations.create(invitation);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "member.invite",
    targetType: "invitation",
    targetId: email,
    after: { email, role: input.role },
    at: now,
  });
  return invitation;
}

export async function revokeInvitation(
  deps: UseCaseDeps,
  principal: Principal,
  invitationId: string,
): Promise<void> {
  authorize(principal, principal.orgId, "member.write");
  const inv = await deps.invitations.get(invitationId);
  if (!inv || inv.orgId !== principal.orgId) throw notFound("Invitation", invitationId);
  await deps.invitations.delete(invitationId);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "member.revokeInvite",
    targetType: "invitation",
    targetId: inv.email,
    at: deps.clock.now(),
  });
}

/**
 * Converts any pending invitations for this user's email into memberships.
 * Called on login. Idempotent — skips orgs the user already belongs to.
 * Returns the org ids the user was newly added to.
 */
export async function acceptInvitationsForUser(
  deps: UseCaseDeps,
  user: { userId: string; email: string },
): Promise<string[]> {
  const email = normalizeEmail(user.email);
  const pending = await deps.invitations.listPendingByEmail(email);
  const joined: string[] = [];

  for (const inv of pending) {
    const existing = await deps.members.get(inv.orgId, user.userId);
    if (!existing) {
      const now = deps.clock.now();
      await deps.members.upsert({
        orgId: inv.orgId,
        userId: user.userId,
        role: inv.role,
        email,
        createdAt: now,
      });
      joined.push(inv.orgId);
      await deps.audit.append({
        orgId: inv.orgId,
        actorId: user.userId,
        ...(email ? { actorEmail: email } : {}),
        action: "member.join",
        targetType: "member",
        targetId: user.userId,
        after: { email, role: inv.role },
        at: now,
      });
    }
    await deps.invitations.update({
      ...inv,
      status: "accepted",
      acceptedAt: deps.clock.now(),
      acceptedBy: user.userId,
    });
  }
  return joined;
}

export async function changeMemberRole(
  deps: UseCaseDeps,
  principal: Principal,
  input: { userId: string; role: Role },
): Promise<Membership> {
  authorize(principal, principal.orgId, "member.write");
  if (!ASSIGNABLE.includes(input.role)) {
    throw validation("Role must be admin, writer or reader", { role: input.role });
  }

  const target = await deps.members.get(principal.orgId, input.userId);
  if (!target) throw notFound("Member", input.userId);

  // Don't strip the last owner of ownership.
  if (target.role === "owner") {
    throw forbidden("The owner's role cannot be changed");
  }

  const now = deps.clock.now();
  const updated: Membership = { ...target, role: input.role };
  await deps.members.upsert(updated);

  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "member.changeRole",
    targetType: "member",
    targetId: input.userId,
    before: { role: target.role },
    after: { role: input.role },
    at: now,
  });
  return updated;
}

export async function removeMember(
  deps: UseCaseDeps,
  principal: Principal,
  userId: string,
): Promise<void> {
  authorize(principal, principal.orgId, "member.write");
  if (userId === principal.userId) throw forbidden("You cannot remove yourself");

  const target = await deps.members.get(principal.orgId, userId);
  if (!target) throw notFound("Member", userId);
  if (target.role === "owner") throw forbidden("The owner cannot be removed");

  await deps.members.remove(principal.orgId, userId);
  await deps.audit.append({
    orgId: principal.orgId,
    ...actorFields(principal),
    action: "member.remove",
    targetType: "member",
    targetId: userId,
    before: { role: target.role, email: target.email },
    at: deps.clock.now(),
  });
}
