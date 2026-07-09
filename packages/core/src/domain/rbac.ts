import type { Principal, Role } from "@launchsoftly/types";
import { forbidden } from "./errors.js";

/** Actions gated by role. Extend as features grow. */
export type Permission =
  | "project.read"
  | "project.write"
  | "flag.read"
  | "flag.write"
  | "flag.toggle"
  | "segment.write"
  | "member.read"
  | "member.write"
  | "sdkkey.write"
  // A writer may PROPOSE changes in an approval-gated environment; only an
  // admin/owner may REVIEW (approve/reject) them, and never their own.
  | "changerequest.create"
  | "changerequest.review"
  | "env.write";

/** Role → permissions. `owner`/`admin` are supersets of `writer`. */
const READER: Permission[] = ["project.read", "flag.read", "member.read"];
const WRITER: Permission[] = [
  ...READER,
  "flag.write",
  "flag.toggle",
  "segment.write",
  "changerequest.create",
];
// Creating projects and assigning people to them is an admin/owner concern.
const ADMIN: Permission[] = [
  ...WRITER,
  "project.write",
  "member.write",
  "sdkkey.write",
  "changerequest.review",
  "env.write",
];

const GRANTS: Record<Role, Permission[]> = {
  reader: READER,
  writer: WRITER,
  admin: ADMIN,
  owner: ADMIN,
};

export function can(principal: Principal, permission: Permission): boolean {
  return GRANTS[principal.role]?.includes(permission) ?? false;
}

/** Throws FORBIDDEN unless the principal is in `orgId` and holds `permission`. */
export function authorize(
  principal: Principal,
  orgId: string,
  permission: Permission,
): void {
  if (principal.orgId !== orgId) throw forbidden("Wrong tenant");
  if (!can(principal, permission)) throw forbidden(`Missing permission: ${permission}`);
}
