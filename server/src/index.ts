import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { liveDeps } from "./context.js";
import { SnapshotService } from "./snapshot.js";

const port = Number(process.env.PORT ?? 8787);
const deps = liveDeps();
const snapshots = new SnapshotService(deps, {
  file: process.env.SNAPSHOT_FILE ?? join(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"), "snapshot.json"),
});
snapshots.start();

const app = createApp(deps, snapshots, {
  allowLiveBaskets: process.env.ALLOW_LIVE_BASKETS === "1",
  corsOrigin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim()) : "*",
});
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`basket engine listening on port ${info.port}`);
});
