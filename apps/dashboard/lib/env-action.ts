"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { ENV_COOKIE } from "./current-env.js";

export async function setEnvAction(envId: string): Promise<void> {
  const store = await cookies();
  store.set(ENV_COOKIE, envId, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}
