/**
 * @launchsoftly/js — isomorphic client SDK (browser, React Native, Node).
 *
 * It speaks only the gateway wire protocol (`/v1/stream` SSE), keeps a local
 * snapshot in memory, and evaluates flags LOCALLY using the shared eval-core
 * engine — so `variation()` is synchronous and offline-tolerant. It never
 * imports firebase, so the backend can change without touching this SDK.
 */
import { evaluate } from "@launchsoftly/eval-core";
import type {
  EnvFlagSnapshot,
  EvalContext,
  EvalEvent,
  EvalResult,
  Flag,
  FlagKey,
  FlagValue,
} from "@launchsoftly/types";

export interface ClientOptions {
  gatewayUrl: string;
  sdkKey: string;
  /** Auto-reconnect on stream drop (default true). */
  reconnect?: boolean;
  /** Base reconnect delay in ms (default 1000, capped at 30s). */
  reconnectBaseMs?: number;
  /** Report evaluation events to the gateway for insights (default true). */
  sendEvents?: boolean;
  /** How often to flush queued events, in ms (default 10000). */
  eventsFlushIntervalMs?: number;
}

type ChangeListener = (snapshot: EnvFlagSnapshot) => void;

export class LaunchSoftlyClient {
  private snapshot: EnvFlagSnapshot | null = null;
  private listeners = new Set<ChangeListener>();
  private controller: AbortController | null = null;
  private closed = false;
  private readyResolve!: () => void;
  private ready: Promise<void>;
  private eventQueue: EvalEvent[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly opts: ClientOptions) {
    this.ready = new Promise((res) => (this.readyResolve = res));
  }

  /** Opens the stream and resolves once the first snapshot has arrived. */
  async start(): Promise<void> {
    void this.connectLoop();
    if (this.opts.sendEvents !== false) {
      this.flushTimer = setInterval(() => void this.flushEvents(), this.opts.eventsFlushIntervalMs ?? 10_000);
    }
    return this.ready;
  }

  /** Synchronously evaluate a flag against the cached snapshot. */
  variation(flagKey: FlagKey, context: EvalContext, defaultValue: FlagValue): FlagValue {
    return this.detail(flagKey, context, defaultValue).value;
  }

  /** Like `variation`, but returns the full result (value + reason). */
  detail(flagKey: FlagKey, context: EvalContext, defaultValue: FlagValue): EvalResult {
    const result = this.evaluateLocal(flagKey, context, defaultValue);
    if (this.opts.sendEvents !== false) {
      this.eventQueue.push({
        flagKey,
        variationIndex: result.variationIndex,
        reasonKind: result.reason.kind,
        contextKey: context.key,
        at: new Date().toISOString(),
      });
    }
    return result;
  }

  private evaluateLocal(flagKey: FlagKey, context: EvalContext, defaultValue: FlagValue): EvalResult {
    const snap = this.snapshot;
    if (!snap) {
      return { value: defaultValue, variationIndex: null, reason: { kind: "ERROR", error: "FLAG_NOT_FOUND" } };
    }
    const def = snap.flags[flagKey];
    const flag: Flag | undefined = def
      ? {
          orgId: "",
          projectId: "",
          key: def.key,
          kind: def.kind,
          name: def.key,
          variations: def.variations,
          tags: [],
          temporary: false,
          createdAt: "",
          updatedAt: "",
        }
      : undefined;
    return evaluate({
      flag,
      config: snap.configs[flagKey],
      segments: snap.segments,
      context,
      defaultValue,
    });
  }

  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Sends any queued evaluation events to the gateway. */
  async flushEvents(): Promise<void> {
    if (this.eventQueue.length === 0) return;
    const events = this.eventQueue;
    this.eventQueue = [];
    try {
      await fetch(`${this.opts.gatewayUrl.replace(/\/$/, "")}/v1/events`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.opts.sdkKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ events }),
      });
    } catch {
      // Re-queue on failure so events aren't lost.
      this.eventQueue.unshift(...events);
    }
  }

  close(): void {
    this.closed = true;
    this.controller?.abort();
    if (this.flushTimer) clearInterval(this.flushTimer);
    void this.flushEvents();
  }

  // --- internals ----------------------------------------------------------

  private async connectLoop(): Promise<void> {
    let attempt = 0;
    const base = this.opts.reconnectBaseMs ?? 1000;
    while (!this.closed) {
      try {
        await this.streamOnce();
        attempt = 0; // clean disconnect → reset backoff
      } catch {
        if (this.closed || this.opts.reconnect === false) break;
      }
      if (this.closed || this.opts.reconnect === false) break;
      const delay = Math.min(base * 2 ** attempt++, 30_000);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  private async streamOnce(): Promise<void> {
    this.controller = new AbortController();
    const url = `${this.opts.gatewayUrl.replace(/\/$/, "")}/v1/stream`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${this.opts.sdkKey}`, Accept: "text/event-stream" },
      signal: this.controller.signal,
    });
    if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        this.handleFrame(frame);
      }
    }
  }

  private handleFrame(frame: string): void {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    const data = JSON.parse(dataLines.join("\n"));

    if (event === "put") {
      this.snapshot = data as EnvFlagSnapshot;
    } else if (event === "patch") {
      if (!this.snapshot) return;
      const { flagKey, config } = data as { flagKey: FlagKey; config: EnvFlagSnapshot["configs"][string] };
      this.snapshot = {
        ...this.snapshot,
        configs: { ...this.snapshot.configs, [flagKey]: config },
        version: Math.max(this.snapshot.version, config.version),
      };
    } else {
      return; // ping / unknown
    }

    this.readyResolve();
    for (const l of this.listeners) l(this.snapshot!);
  }
}

export type { EvalContext, EvalResult, FlagValue } from "@launchsoftly/types";
