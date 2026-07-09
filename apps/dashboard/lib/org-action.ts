"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { ORG_COOKIE } from "./server/session.js";
import { ENV_COOKIE } from "./current-env.js";

export async function setOrgAction(orgId: string): Promise<void> {
  const store = await cookies();
  store.set(ORG_COOKIE, orgId, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  // The previously selected env belongs to the old org; reset to that org's default.
  store.delete(ENV_COOKIE);
  revalidatePath("/", "layout");
}
