import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createApp, snapshotCoins } from "./app.js";
import { demoFromEnv, liveDeps } from "./context.js";
import { SnapshotService } from "./snapshot.js";
import { startKeepAlive } from "./lib/keepAlive.js";

const port = Number(process.env.PORT ?? 8787);
const deps = liveDeps();
const snapshots = new SnapshotService(deps, {
  file: process.env.SNAPSHOT_FILE ?? join(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"), "snapshot.json"),
});
snapshots.start();

// Devnet demo mode, when DEVNET_TREASURY_SECRET is set. A bad secret disables the demo, not the server.
const demo = await demoFromEnv(deps).catch((e: unknown) => {
  console.error(`[demo] disabled: ${e instanceof Error ? e.message : String(e)}`);
  return undefined;
});
if (demo) {
  console.log(`[demo] devnet demo on; treasury ${demo.treasury.publicKey.toBase58()}`);
  // Create the mock mints of the buyable baskets ahead of the first buy, whenever the snapshot changes.
  let warmed: string | null = null;
  const warm = () => {
    const s = snapshots.current;
    if (!s || s.updatedAt === warmed) return;
    warmed = s.updatedAt;
    void demo.prewarm(snapshotCoins(s));
  };
  setInterval(warm, 60_000).unref();
  setTimeout(warm, 5_000).unref();
  const treasury = () => void demo.checkTreasury();
  setInterval(treasury, 5 * 60_000).unref();
  setTimeout(treasury, 3_000).unref();
}

const app = createApp({ ...deps, demo }, snapshots, {
  allowLiveBaskets: process.env.ALLOW_LIVE_BASKETS === "1",
  corsOrigin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim()) : "*",
});
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`basket engine listening on port ${info.port}`);
  // Keep the free Render instance awake (it sleeps after 15 idle minutes).
  startKeepAlive();
});
