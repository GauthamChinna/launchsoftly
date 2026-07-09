import { redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/flags");

  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="grid size-11 place-items-center rounded-xl bg-primary text-primary-contrast">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13z" />
            </svg>
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Welcome to LaunchSoftly</h1>
          <p className="mt-1 text-sm text-muted">Sign in to manage your feature flags.</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
