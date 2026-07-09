/**
 * End-to-end live-delivery demo. Run against the Firestore emulator:
 *
 *   pnpm demo   (from repo root — starts emulator + this script)
 *
 * It seeds a flag, starts the gateway in-process, connects the SDK, then
 * toggles / retargets the flag and shows the SDK reflect each change live —
 * proving the whole delivery loop without any redeploy.
 */
import { createHash } from "node:crypto";
import { createFirestoreServices } from "@launchsoftly/adapters-firestore";
import { buildGateway } from "@launchsoftly/gateway";
import { createFlag, setTargeting, toggleFlag } from "@launchsoftly/core";
import type { Principal } from "@launchsoftly/types";
import { LaunchSoftlyClient } from "@launchsoftly/js";

const ORG = "org_demo";
const PROJECT = "proj_web";
const ENV = "env_prod";
const FLAG = "new-checkout";
const SDK_KEY = "client-demo-key-123";
const GATEWAY_PORT = 8790;

const now = () => new Date().toISOString();
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll the SDK until `predicate` holds or we time out. */
async function waitFor(predicate: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(50);
  }
  throw new Error(`timed out waiting for: ${label}`);
}

async function main(): Promise<void> {
  const { deps, flagStream } = createFirestoreServices({
    projectId: "demo-launchsoftly",
    emulatorHost: process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080",
  });

  const admin: Principal = { userId: "u_admin", orgId: ORG, role: "admin" };

  // --- 1. Seed tenant, project, env, membership, SDK key ------------------
  await deps.orgs.create({ id: ORG, name: "Demo Org", createdAt: now(), updatedAt: now() });
  await deps.projects.create({ id: PROJECT, orgId: ORG, key: "web", name: "Web App", createdAt: now(), updatedAt: now() });
  await deps.envs.create({ id: ENV, orgId: ORG, projectId: PROJECT, key: "production", name: "Production", createdAt: now() ,updatedAt: now() });
  await deps.members.upsert({ orgId: ORG, userId: admin.userId, role: "admin", createdAt: now() });
  await deps.sdkKeys.create({
    keyHash: sha256(SDK_KEY),
    orgId: ORG,
    projectId: PROJECT,
    envId: ENV,
    type: "client",
    name: "demo client key",
    maskedKey: `${SDK_KEY.slice(0, 12)}…${SDK_KEY.slice(-4)}`,
    clientKey: SDK_KEY,
    createdAt: now(),
  });

  // --- 2. Create the flag (off by default in the env) ---------------------
  await createFlag(deps, admin, {
    projectId: PROJECT,
    key: FLAG,
    kind: "boolean",
    name: "New checkout",
    variations: [{ value: false, name: "off" }, { value: true, name: "on" }],
    envIds: [ENV],
  });
  console.log("✔ seeded flag, project, env, sdk key\n");

  // --- 3. Start the gateway in-process ------------------------------------
  const gateway = buildGateway({ deps, flagStream });
  await gateway.listen({ port: GATEWAY_PORT, host: "127.0.0.1" });
  console.log(`✔ gateway listening on http://127.0.0.1:${GATEWAY_PORT}\n`);

  // --- 4. Connect the SDK -------------------------------------------------
  const client = new LaunchSoftlyClient({ gatewayUrl: `http://127.0.0.1:${GATEWAY_PORT}`, sdkKey: SDK_KEY });
  const inUser = { key: "user_india", attributes: { country: "IN" } };
  const usUser = { key: "user_usa", attributes: { country: "US" } };
  const evalIn = () => client.variation(FLAG, inUser, false);
  const evalUs = () => client.variation(FLAG, usUser, false);

  await client.start();
  console.log(`① initial (flag off):        IN=${evalIn()}  US=${evalUs()}   → expect false / false`);

  // --- 5. Toggle ON — SDK should flip live --------------------------------
  await toggleFlag(deps, admin, { envId: ENV, flagKey: FLAG, on: true });
  await waitFor(() => evalIn() === true, "flag on reaches SDK");
  console.log(`② after toggle ON:           IN=${evalIn()}  US=${evalUs()}   → expect true / true`);

  // --- 6. Add a targeting rule: only country=IN gets it -------------------
  await setTargeting(deps, admin, {
    envId: ENV,
    flagKey: FLAG,
    fallthrough: { variation: 0 }, // default OFF…
    rules: [{ id: "r_in", clauses: [{ attribute: "attributes.country", op: "in", values: ["IN"] }], serve: { variation: 1 } }],
  });
  await waitFor(() => evalUs() === false, "targeting rule reaches SDK");
  console.log(`③ after targeting (IN only): IN=${evalIn()}  US=${evalUs()}   → expect true / false`);

  // --- 7. Toggle OFF ------------------------------------------------------
  await toggleFlag(deps, admin, { envId: ENV, flagKey: FLAG, on: false });
  await waitFor(() => evalIn() === false, "flag off reaches SDK");
  console.log(`④ after toggle OFF:          IN=${evalIn()}  US=${evalUs()}   → expect false / false`);

  console.log("\n✅ live-delivery loop verified — SDK reflected every change with no redeploy.");

  client.close();
  await gateway.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("demo failed:", err);
  process.exit(1);
});
