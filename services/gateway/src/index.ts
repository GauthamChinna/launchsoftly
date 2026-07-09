import { createFirestoreServices } from "@launchsoftly/adapters-firestore";
import { buildGateway } from "./server.js";

const projectId = process.env["GOOGLE_CLOUD_PROJECT"] ?? "demo-launchsoftly";
const emulatorHost = process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080";
const port = Number(process.env["PORT"] ?? 8787);

const { deps, flagStream } = createFirestoreServices({ projectId, emulatorHost });
const app = buildGateway({ deps, flagStream });

app
  .listen({ port, host: "0.0.0.0" })
  .then((addr) => console.log(`[gateway] listening on ${addr} (project=${projectId}, emulator=${emulatorHost})`))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
