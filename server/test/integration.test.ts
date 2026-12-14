import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { config } from "../src/config.js";
import { type BasketResult, buildBasket } from "../src/engine/basket.js";
import { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

/** Replays real responses recorded with `npm run capture-fixtures -- solana-meme-coins`. No network. */
const CATEGORY = "solana-meme-coins";
const deps = fixtureDeps(CATEGORY);
const now = Date.parse(deps.fx.recordedAt);

describe(`basket build from recorded fixtures (${CATEGORY})`, () => {
  let b: BasketResult;
  beforeAll(async () => {
    b = await buildBasket(deps.src, deps.jup, CATEGORY, deps.fx.basketUsd, now, deps.rpc);
  });

  it("forms a basket of 4–6 tokens", () => {
    expect(b.status).toBe("ok");
    expect(b.tokens.length).toBeGreaterThanOrEqual(config.weights.minTokens);
    expect(b.tokens.length).toBeLessThanOrEqual(config.weights.maxTokens);
  });

  it("reproduces the recorded selection", () => {
    expect(b.tokens.map((t) => t.symbol).sort()).toEqual(["BOME", "FARTCOIN", "FWOG", "NEET", "TROLL", "WIF"]);
    // Logos from /coins/markets, for the app's chrome coins.
    for (const t of b.tokens) expect(t.image).toMatch(/^https:\/\/coin-images\.coingecko\.com\//);
  });

  it("respects weight caps and sums to 100%", () => {
    const sum = b.tokens.reduce((s, t) => s + t.weight, 0) + b.unallocatedWeight;
    expect(sum).toBeCloseTo(1, 6);
    for (const t of b.tokens) {
      expect(t.weight).toBeLessThanOrEqual(config.weights.maxWeight + 1e-9);
      expect(t.positionUsd).toBeLessThanOrEqual((t.metrics.bestPoolLiquidityUsd ?? 0) * config.weights.maxShareOfPoolLiquidity + 1e-9);
    }
  });

  it("includes only tokens that passed every check, exit test and stress quote included", () => {
    for (const t of b.tokens) {
      expect(t.checks.filter((c) => c.status !== "pass")).toEqual([]);
      expect(t.authority.label).toBe("revoked");
      expect(t.exit.passed).toBe(true);
      expect(t.exit.quote.priceImpact!).toBeLessThanOrEqual(config.exitTest.maxPriceImpact);
      expect(t.exit.stress?.usdIn).toBeCloseTo(t.positionUsd * config.exitTest.stressMultiplier);
      expect(t.metrics.bestPoolLiquidityUsd!).toBeGreaterThanOrEqual(config.safety.minBestPoolLiquidityUsd);
      expect(t.metrics.top10HolderShare!).toBeLessThan(config.safety.maxTop10HolderShare);
    }
  });

  it("gives every rejected token a reason", () => {
    expect(b.rejected.length).toBeGreaterThan(0);
    for (const r of b.rejected) expect(r.reasons.length).toBeGreaterThan(0);
    const reasons = Object.fromEntries(b.rejected.map((r) => [r.symbol, r.reasons.join("; ")]));
    expect(reasons["BONK"]).toMatch(/best pool liquidity/);
    expect(reasons["TRUMP"]).toMatch(/FDV is .*x market cap/);
  });

  it("checks the chain when CoinGecko reports an active authority (PONKE: CoinGecko 'yes', chain revoked)", () => {
    const ponke = b.rejected.find((r) => r.symbol === "PONKE")!;
    const auth = ponke.checks.find((c) => c.id === "authorities")!;
    expect(auth.status).toBe("pass");
    expect(auth.value).toBe("REVOKED: mint revoked (RPC); freeze revoked (RPC)");
  });

  it("resolves authorities CoinGecko left null via RPC instead of rejecting them as unresolved", () => {
    const all = [...b.tokens.map((t) => t.checks), ...b.rejected.map((r) => r.checks)].flat().filter((c) => c.id === "authorities");
    const viaRpc = all.filter((c) => c.value?.includes("(RPC)"));
    expect(viaRpc.length).toBeGreaterThan(0);
    for (const c of viaRpc) expect(c.status).toBe("pass");
    expect(all.some((c) => c.reason?.includes("UNRESOLVED"))).toBe(false);
  });

  it("reports exit cost, riskometer and heat", () => {
    expect(b.exitCost!.totalUsdIn).toBeCloseTo(deps.fx.basketUsd);
    expect(b.exitCost!.basketExitCost).toBe(Math.max(0, b.exitCost!.basketExitCostRaw));
    expect(b.exitCost!.basketExitCost).toBeGreaterThanOrEqual(0);
    expect(b.exitCost!.basketExitCostRaw).toBeCloseTo(1 - b.exitCost!.totalUsdOut / b.exitCost!.totalUsdIn, 12);
    expect(b.exitCost!.weightedPriceImpact).toBeLessThan(config.exitTest.maxPriceImpact);
    expect(["LOW", "MODERATE", "HIGH", "VERY_HIGH"]).toContain(b.riskometer!.level);
    expect(b.riskometer!.basketVolatility).toBeGreaterThan(0);
    expect(["HOT", "WARM", "COOLING"]).toContain(b.heat.label);
  });
});

describe("API routes (served from a snapshot built from fixtures)", () => {
  const dir = mkdtempSync(join(tmpdir(), "nb-snap-"));
  const file = join(dir, "snapshot.json");
  const snapshots = new SnapshotService(deps, { file, log: () => {} });
  const app = createApp({ src: deps.src, jup: deps.jup, rpc: deps.rpc }, snapshots);

  it("returns 503 while the first snapshot is being built", async () => {
    const res = await app.request("/narratives");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it("builds and persists a snapshot with full baskets", async () => {
    const snap = await snapshots.refresh(now);
    expect(snap.narratives.narratives.map((n) => n.id)).toEqual([CATEGORY]);
    expect(snap.baskets[CATEGORY]!.status).toBe("ok");
    expect(existsSync(file)).toBe(true);
    const reloaded = new SnapshotService(deps, { file, log: () => {} }).load();
    expect(reloaded?.updatedAt).toBe(snap.updatedAt);
  });

  it("GET /health", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", snapshotUpdatedAt: new Date(now).toISOString() });
  });

  it("GET /narratives serves the snapshot with updatedAt and the full basket", async () => {
    const res = await app.request("/narratives");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { updatedAt: string; narratives: { id: string; flag: string; heat: { label: string }; basket: { tokens: { symbol: string; weight: number }[] } }[] };
    expect(body.updatedAt).toBe(new Date(now).toISOString());
    const n = body.narratives[0]!;
    expect(n.id).toBe(CATEGORY);
    expect(n.flag).toBe("basketable");
    expect(["HOT", "WARM", "COOLING"]).toContain(n.heat.label);
    // The snapshot's basket is the full one (after exit quotes), not the pre-quote estimate.
    expect(n.basket.tokens.map((t) => t.symbol).sort()).toEqual(["BOME", "FARTCOIN", "FWOG", "NEET", "TROLL", "WIF"]);
    expect((await app.request("/narratives?all=1")).status).toBe(200);
  });

  it("GET /baskets/:categoryId returns the snapshot basket with plain-English reasons", async () => {
    const res = await app.request(`/baskets/${CATEGORY}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as BasketResult & { updatedAt: string; source: string };
    expect(body.source).toBe("snapshot");
    expect(body.updatedAt).toBe(new Date(now).toISOString());
    expect(body.tokens.length).toBeGreaterThanOrEqual(4);
    expect(body.tokens[0]!.checks.map((c) => c.id)).toEqual(
      expect.arrayContaining(["asset_type", "volume_24h", "fdv_mcap", "authorities", "liquidity", "wash_trading", "pool_age", "holders", "exit_impact"]),
    );
    expect(body.tokens[0]!.plain).toHaveLength(body.tokens[0]!.checks.length);
    expect(body.rejected[0]!.plain.length).toBeGreaterThan(0);
    expect(body.exitCost!.basketExitCost).toBeGreaterThanOrEqual(0);
  });

  it("sends CORS headers", async () => {
    const res = await app.request("/narratives", { headers: { Origin: "https://example.app" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("rejects a bad size, a non-default size without live builds, and an unknown category", async () => {
    expect((await app.request(`/baskets/${CATEGORY}?size=-5`)).status).toBe(400);
    expect((await app.request(`/baskets/${CATEGORY}?size=250`)).status).toBe(400);
    expect((await app.request("/baskets/does-not-exist")).status).toBe(404);
  });

  it("marks a theme no_safe_basket (with the reason) when its exit tests fail", async () => {
    const noRoutes = { quote: async () => { throw new Error("HTTP 400: no route"); } };
    const s2 = new SnapshotService({ ...deps, jup: noRoutes }, { file: join(dir, "s2.json"), log: () => {} });
    const snap = await s2.refresh(now);
    expect(snap.narratives.narratives).toEqual([]);
    const n = snap.narratives.noSafeBasket![0]!;
    expect(n).toMatchObject({ id: CATEGORY, flag: "no_safe_basket" });
    expect(n.reason).toMatch(/^only 0 coins passed every check; an orbit needs at least 4 moons; exit test failed for /);
    expect(n.reason).toMatch(/no Jupiter route to USDC/);
  });
});
