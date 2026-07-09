import Fastify, { type FastifyInstance } from "fastify";
import { applyAllDueScheduledChanges, evaluateFlag, recordEvaluations, type UseCaseDeps } from "@launchsoftly/core";
import type { FlagStream } from "@launchsoftly/core";
import type { EvalRequest, EventBatch, StreamEvent } from "@launchsoftly/types";
import { authenticate, extractKey } from "./auth.js";

export interface GatewayDeps {
  deps: UseCaseDeps;
  flagStream: FlagStream;
}

const PING_MS = 25_000;

/**
 * The SDK-facing gateway. SDKs speak this HTTP contract and never touch the
 * backend directly, so the backend (Firestore now, Postgres+Redis later) can be
 * swapped without re-releasing a single SDK.
 */
export function buildGateway({ deps, flagStream }: GatewayDeps): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get("/health", async () => ({ status: "ok" }));

  // --- Scheduler trigger: apply due scheduled changes across all orgs -------
  // A managed scheduler (Cloud Scheduler, k8s CronJob) POSTs here on an
  // interval. Guarded by a shared secret so it isn't publicly triggerable.
  app.post("/internal/apply-due", async (req, reply) => {
    const secret = process.env["CRON_SECRET"];
    if (!secret) return reply.code(503).send({ error: { code: "NOT_CONFIGURED", message: "CRON_SECRET not set" } });
    const provided = extractKey(req.headers.authorization, undefined) ?? (req.headers["x-cron-secret"] as string | undefined);
    if (provided !== secret) return reply.code(401).send({ error: { code: "UNAUTHORIZED", message: "Bad cron secret" } });
    const applied = await applyAllDueScheduledChanges(deps);
    return reply.send({ applied });
  });

  // --- Server-side single-flag evaluation (server SDKs) -------------------
  app.post("/v1/eval", async (req, reply) => {
    const key = extractKey(req.headers.authorization, undefined);
    const authed = await authenticate(deps.sdkKeys, key);
    if (!authed) return reply.code(401).send({ error: { code: "UNAUTHORIZED", message: "Invalid SDK key" } });

    const body = req.body as EvalRequest;
    if (!body?.flagKey || !body?.context?.key) {
      return reply.code(400).send({ error: { code: "VALIDATION", message: "flagKey and context.key are required" } });
    }
    const result = await evaluateFlag(deps.flags, {
      orgId: authed.orgId,
      envId: authed.envId,
      flagKey: body.flagKey,
      context: body.context,
      defaultValue: body.defaultValue,
    });
    return reply.send(result);
  });

  // --- Evaluation events (flag insights) -----------------------------------
  app.post("/v1/events", async (req, reply) => {
    const key = extractKey(req.headers.authorization, undefined);
    const authed = await authenticate(deps.sdkKeys, key);
    if (!authed) return reply.code(401).send({ error: { code: "UNAUTHORIZED", message: "Invalid SDK key" } });

    const body = req.body as EventBatch;
    const events = Array.isArray(body?.events) ? body.events : [];
    await recordEvaluations(deps, {
      orgId: authed.orgId,
      projectId: authed.projectId,
      envId: authed.envId,
      events,
    });
    return reply.code(202).send({ accepted: events.length });
  });

  // --- Real-time streaming (client SDKs evaluate locally) ------------------
  app.get("/v1/stream", async (req, reply) => {
    const q = req.query as { sdkKey?: string };
    const key = extractKey(req.headers.authorization, q.sdkKey);
    const authed = await authenticate(deps.sdkKeys, key);
    if (!authed) return reply.code(401).send({ error: { code: "UNAUTHORIZED", message: "Invalid SDK key" } });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });

    const send = (event: StreamEvent) => {
      reply.raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    };

    // 1. Initial full snapshot.
    const snapshot = await deps.flags.getEnvSnapshot(authed.orgId, authed.envId);
    send({ type: "put", data: snapshot });

    // 2. Live patches whenever a config changes.
    const unsubscribe = flagStream.subscribe(authed.orgId, authed.envId, (change) => {
      send({ type: "patch", data: change });
    });

    // 3. Keep-alive.
    const ping = setInterval(() => send({ type: "ping", data: { at: new Date().toISOString() } }), PING_MS);

    req.raw.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });

    return reply; // hijacked; response stays open
  });

  return app;
}
