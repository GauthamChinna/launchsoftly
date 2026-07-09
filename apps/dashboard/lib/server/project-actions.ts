"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { assignMemberProjects, createProject, deleteProject, renameProject, DomainError } from "@launchsoftly/core";
import { getServices } from "./services.js";
import { requireSession } from "./session.js";
import { PROJECT_COOKIE } from "./session.js";
import { ENV_COOKIE } from "../current-env.js";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

function toError(e: unknown): ActionResult {
  if (e instanceof DomainError) return { ok: false, error: e.message };
  return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
}

export async function setProjectAction(projectId: string): Promise<void> {
  const store = await cookies();
  store.set(PROJECT_COOKIE, projectId, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  store.delete(ENV_COOKIE); // envs are per-project; reset to the new project's default
  revalidatePath("/", "layout");
}

export async function createProjectAction(input: { key: string; name: string }): Promise<ActionResult & { projectId?: string }> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    const project = await createProject(deps, principal, input);
    // Switch to the new project.
    const store = await cookies();
    store.set(PROJECT_COOKIE, project.id, { path: "/", maxAge: 60 * 60 * 24 * 365 });
    store.delete(ENV_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true, projectId: project.id };
  } catch (e) {
    return toError(e);
  }
}

export async function renameProjectAction(input: { projectId: string; name: string }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await renameProject(deps, principal, input);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function deleteProjectAction(input: { projectId: string }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await deleteProject(deps, principal, input);
    // Drop the active-project cookie so the session falls back to another project.
    const store = await cookies();
    store.delete(PROJECT_COOKIE);
    store.delete(ENV_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

export async function assignProjectsAction(input: { userId: string; projectIds: string[] }): Promise<ActionResult> {
  try {
    const { principal } = await requireSession();
    const { deps } = getServices();
    await assignMemberProjects(deps, principal, input);
    revalidatePath("/team");
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
