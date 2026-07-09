import { pageContext } from "@/lib/server/context";
import { getEnvInsights } from "@/lib/server/queries";
import { InsightsDashboard } from "@/components/insights-dashboard";

export const dynamic = "force-dynamic";

export default async function InsightsPage() {
  const { env } = await pageContext();
  const data = await getEnvInsights(env.id);

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Insights</h1>
        <p className="mt-1 text-sm text-muted">
          Flag evaluation traffic reported by your SDKs in the{" "}
          <span className="font-medium text-text">{env.name}</span> environment.
        </p>
      </header>

      <InsightsDashboard envName={env.name} data={data} />
    </div>
  );
}
