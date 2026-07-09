import "server-only";
import type { Environment } from "@launchsoftly/core";
import type { Principal } from "@launchsoftly/types";
import { getCurrentEnv } from "../current-env.js";
import { listEnvironments } from "./services.js";
import { requireSession } from "./session.js";

export interface PageContext {
  principal: Principal;
  projectId: string;
  envs: Environment[];
  env: Environment;
}

/** Resolves session + tenant environments + the selected env for a page. */
export async function pageContext(): Promise<PageContext> {
  const { principal, projectId } = await requireSession();
  const envs = await listEnvironments(principal.orgId, projectId);
  const env = await getCurrentEnv(envs);
  return { principal, projectId, envs, env };
}
