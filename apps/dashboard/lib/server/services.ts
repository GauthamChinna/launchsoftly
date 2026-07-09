import "server-only";
import { createFirestoreServices, type FirestoreServices } from "@launchsoftly/adapters-firestore";
import { createProject, DEFAULT_ENVIRONMENTS } from "@launchsoftly/core";
import type { Principal } from "@launchsoftly/types";

let servicesSingleton: FirestoreServices | null = null;

/** Entry point every server action / RSC uses to reach the domain. */
export function getServices(): FirestoreServices {
  if (!servicesSingleton) {
    const emulatorHost = process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080";
    servicesSingleton = createFirestoreServices({
      projectId: process.env["GOOGLE_CLOUD_PROJECT"] ?? "demo-launchsoftly",
      emulatorHost,
      authEmulatorHost: process.env["FIREBASE_AUTH_EMULATOR_HOST"] ?? "127.0.0.1:9099",
    });
  }
  return servicesSingleton;
}

/**
 * Ensures a freshly-authenticated user has an organization to work in. On first
 * login we create a personal org (they become its owner), a default project,
 * and the standard environments. Idempotent.
 *
 * Returns the user's tenant context: { orgId, projectId }.
 */
export async function ensureUserOrg(
  uid: string,
  email: string | undefined,
): Promise<{ orgId: string; projectId: string }> {
  const { deps } = getServices();
  const existing = await deps.members.findByUserId(uid);
  if (existing[0]) {
    const projectId = await firstProjectId(existing[0].orgId);
    if (projectId) return { orgId: existing[0].orgId, projectId };
  }

  const now = new Date().toISOString();
  const orgId = `org_${uid}`;

  await deps.orgs.create({
    id: orgId,
    name: email ? `${email.split("@")[0]}'s org` : "My organization",
    createdAt: now,
    updatedAt: now,
  });
  await deps.members.upsert({
    orgId,
    userId: uid,
    role: "owner",
    ...(email ? { email } : {}),
    createdAt: now,
  });

  // Reuse the same use-case new projects go through, so the default project and
  // its environments share the exact scheme (env ids = `${projectId}__${key}`).
  const owner: Principal = { userId: uid, orgId, role: "owner" };
  const project = await createProject(deps, owner, { key: "default", name: "Default project" });
  return { orgId, projectId: project.id };
}

/** The first (default) project for an org. */
export async function firstProjectId(orgId: string): Promise<string | null> {
  const { deps } = getServices();
  const projects = await deps.projects.listByOrg(orgId);
  return projects[0]?.id ?? null;
}

/** Environments for an org's default project, for the switcher. */
export async function listEnvironments(orgId: string, projectId: string) {
  const { deps } = getServices();
  const envs = await deps.envs.listByProject(orgId, projectId);
  // Stable order: production, staging, development, then anything else (by created time).
  const order: string[] = DEFAULT_ENVIRONMENTS.map((e) => e.key);
  return envs.sort((a, b) => {
    const ai = order.indexOf(a.key);
    const bi = order.indexOf(b.key);
    if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}
