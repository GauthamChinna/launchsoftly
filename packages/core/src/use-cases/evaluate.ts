import type {
  EnvId,
  EvalContext,
  EvalResult,
  FlagKey,
  FlagValue,
  OrgId,
} from "@launchsoftly/types";
import { evaluate as pureEvaluate } from "@launchsoftly/eval-core";
import type { FlagRepository } from "../ports/index.js";

/**
 * Server-side evaluation of a single flag against a live snapshot. Used by the
 * gateway's `/v1/eval` endpoint for server SDKs that evaluate remotely. Client
 * SDKs pull the whole snapshot and call the pure evaluator locally instead.
 */
export async function evaluateFlag(
  flags: FlagRepository,
  args: {
    orgId: OrgId;
    envId: EnvId;
    flagKey: FlagKey;
    context: EvalContext;
    defaultValue: FlagValue;
  },
): Promise<EvalResult> {
  const snapshot = await flags.getEnvSnapshot(args.orgId, args.envId);
  const flagDef = snapshot.flags[args.flagKey];
  const config = snapshot.configs[args.flagKey];

  return pureEvaluate({
    flag: flagDef
      ? {
          orgId: args.orgId,
          projectId: config?.projectId ?? "",
          key: flagDef.key,
          kind: flagDef.kind,
          name: flagDef.key,
          variations: flagDef.variations,
          tags: [],
          temporary: false,
          createdAt: "",
          updatedAt: "",
        }
      : undefined,
    config: config,
    segments: snapshot.segments,
    context: args.context,
    defaultValue: args.defaultValue,
  });
}
