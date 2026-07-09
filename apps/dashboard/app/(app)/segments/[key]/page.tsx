import Link from "next/link";
import { notFound } from "next/navigation";
import { getSegment } from "@launchsoftly/core";
import { getServices } from "@/lib/server/services";
import { pageContext } from "@/lib/server/context";
import { SegmentEditor } from "@/components/segment-editor";
import { SegmentRulesEditor } from "@/components/segment-rules-editor";

export const dynamic = "force-dynamic";

export default async function SegmentDetailPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { principal, projectId } = await pageContext();
  const segment = await getSegment(getServices().deps, principal, projectId, key);
  if (!segment) notFound();

  const canManage = principal.role !== "reader";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/segments" className="text-sm text-muted hover:text-text">← All segments</Link>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">{segment.name}</h1>
        <div className="mt-1 flex items-center gap-2 text-xs text-subtle">
          <code className="font-mono">{segment.key}</code>
          {segment.description ? <><span aria-hidden>·</span><span>{segment.description}</span></> : null}
        </div>
      </div>

      <SegmentEditor
        segmentKey={segment.key}
        canManage={canManage}
        initialIncluded={segment.included}
        initialExcluded={segment.excluded}
      />

      <SegmentRulesEditor
        segmentKey={segment.key}
        canManage={canManage}
        initialRules={segment.rules}
      />

      <p className="text-xs text-subtle">
        Reference this segment from a flag: add a rule and choose <span className="font-medium text-muted">is in segment → {segment.key}</span>.
        Excluded keys are never in the segment, even if a rule would include them.
      </p>
    </div>
  );
}
