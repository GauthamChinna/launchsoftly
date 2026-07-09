import "server-only";
import { cookies } from "next/headers";

const COOKIE = "ls_env";

export interface EnvLike {
  id: string;
  name: string;
  color?: string;
  key: string;
}

/**
 * The env selected via cookie, falling back to the first (Production) env.
 * Takes the org's actual env list since environments are per-tenant.
 */
export async function getCurrentEnv<T extends EnvLike>(envs: readonly T[]): Promise<T> {
  const store = await cookies();
  const id = store.get(COOKIE)?.value;
  const found = envs.find((e) => e.id === id);
  if (found) return found;
  if (!envs[0]) throw new Error("No environments provisioned for this org");
  return envs[0];
}

export { COOKIE as ENV_COOKIE };
