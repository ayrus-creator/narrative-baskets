import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp, liteList } from "../src/app.js";
import { SPARK_POINTS, SnapshotService, toSpark } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

describe("fast theme list", () => {
  it("sparklines are shrunk to a few pre-scaled points", () => {
    const s = toSpark(Array.from({ length: 200 }, (_, i) => 100 + i), 0.05)!;
    expect(s.v.length).toBeLessThanOrEqual(SPARK_POINTS + 1);
    expect(s.v[0]).toBe(0);
    expect(s.v[s.v.length - 1]).toBe(1);
    expect(s.change).toBe(0.05);
    expect(toSpark([1], null)).toBeNull();
  });

  it("GET /narratives?lite=1 answers from the snapshot with only what the cards draw, gzipped", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const now = Date.parse(d.fx.recordedAt);
    const snaps = new SnapshotService(d, { file: join(mkdtempSync(join(tmpdir(), "nb-l-")), "s.json"), log: () => {} });
    await snaps.refresh(now);
    snaps.current!.sparks = { [snaps.current!.narratives.narratives[0]!.id]: { v: [0, 1], change: 0.1 } };
    const app = createApp(d, snaps);
    const t0 = Date.now();
    const r = await app.request("/narratives?lite=1", { headers: { "accept-encoding": "gzip" } });
    expect(Date.now() - t0).toBeLessThan(300);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-encoding")).toBe("gzip");
    const lite = liteList(snaps.current!);
    const first = lite.narratives[0]!;
    expect(first.spark).toEqual({ v: [0, 1], change: 0.1 });
    expect(Object.keys(first.heat).sort()).toEqual(["label", "relativeStrength", "score", "temperature"]);
    // Smaller than the full list: no scan internals the cards never draw.
    const full = await (await app.request("/narratives")).text();
    expect(JSON.stringify(lite).length).toBeLessThan(full.length);
    expect(JSON.stringify(lite)).not.toMatch(/topSolanaTokens|components|excluded|categoriesScanned/);
  });
});
