import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { acceptInvitationsForUser } from "@launchsoftly/core";
import { getServices, ensureUserOrg } from "@/lib/server/services";
import { SESSION_COOKIE } from "@/lib/server/session";

export const runtime = "nodejs";

const EXPIRES_MS = 1000 * 60 * 60 * 24 * 5; // 5 days

/** Exchange a Firebase ID token for an httpOnly session cookie. */
export async function POST(req: Request) {
  const { idToken } = (await req.json()) as { idToken?: string };
  if (!idToken) {
    return NextResponse.json({ error: { code: "VALIDATION", message: "idToken required" } }, { status: 400 });
  }

  const { adminAuth, deps } = getServices();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken, true);
    // First-time users get an org/project/environments provisioned here.
    await ensureUserOrg(decoded.uid, decoded.email);
    // Any pending invitations for this email become memberships now.
    if (decoded.email) {
      await acceptInvitationsForUser(deps, { userId: decoded.uid, email: decoded.email });
    }

    const sessionCookie = await adminAuth.createSessionCookie(idToken, { expiresIn: EXPIRES_MS });
    const store = await cookies();
    store.set(SESSION_COOKIE, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: EXPIRES_MS / 1000,
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Invalid ID token" } }, { status: 401 });
  }
}

/** Sign out — clear the session cookie. */
export async function DELETE() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  return NextResponse.json({ ok: true });
}
