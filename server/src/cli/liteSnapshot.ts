// Writes the app's bundled first-launch theme list (app/assets/themes-fallback.json) from a saved server snapshot,
// for when the live server is still preparing:
//   npm run lite-snapshot                     (.cache/snapshot.json -> ../app/assets/themes-fallback.json)
//   npm run lite-snapshot -- <snapshot.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { liteList } from "../app.js";
import type { Snapshot } from "../snapshot.js";

const root = join(import.meta.dirname, "..", "..");
const src = process.argv[2] ?? join(root, ".cache", "snapshot.json");
const out = process.argv[3] ?? join(root, "..", "app", "assets", "themes-fallback.json");
const s = JSON.parse(readFileSync(src, "utf8")) as Snapshot;
const data = liteList(s);
writeFileSync(out, `${JSON.stringify({ at: Date.parse(s.updatedAt), data })}\n`);
console.log(`wrote ${out}: ${data.narratives.length} ready to launch, ${data.watchlist.length} forming (snapshot ${s.updatedAt})`);
