/**
 * Scheduled-change worker. Applies due scheduled changes on an interval, so
 * they fire even when nobody is using the dashboard. Run this as a long-lived
 * process for self-hosting; on a managed platform prefer Cloud Scheduler →
 * `POST /internal/apply-due` on the gateway instead.
 *
 *   pnpm worker           (from repo root, against the emulator)
 */
import { applyAllDueScheduledChanges } from "@launchsoftly/core";
import { createFirestoreServices } from "@launchsoftly/adapters-firestore";

const projectId = process.env["GOOGLE_CLOUD_PROJECT"] ?? "demo-launchsoftly";
const emulatorHost = process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080";
const intervalMs = Number(process.env["SWEEP_INTERVAL_MS"] ?? 30_000);

const { deps } = createFirestoreServices({ projectId, emulatorHost });

async function sweep(): Promise<void> {
  try {
    const applied = await applyAllDueScheduledChanges(deps);
    if (applied > 0) console.log(`[worker] applied ${applied} scheduled change(s) at ${new Date().toISOString()}`);
  } catch (err) {
    console.error("[worker] sweep failed:", err);
  }
}

console.log(`[worker] sweeping every ${intervalMs}ms (project=${projectId})`);
void sweep();
setInterval(() => void sweep(), intervalMs);
