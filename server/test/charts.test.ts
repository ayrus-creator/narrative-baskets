import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { ChartSource, OnchainOhlcv, OnchainPools } from "../src/clients/types.js";
import { config } from "../src/config.js";
import { type Candle, ChartService, bestPool, rebaseOnGrid, toCandles, weightedIndex } from "../src/engine/charts.js";
import type { Snapshot, SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

const H = 3_600_000;
const SOL = config.swap.solMint;
const MINT_A = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const MINT_B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const MINT_C = "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump";

const candle = (t: number, c: number): Candle => ({ t, o: c, h: c, l: c, c, v: 1 });
const pools = (...rows: [string, string | null][]): OnchainPools => ({
  data: rows.map(([address, reserve]) => ({ id: address, type: "pool", attributes: { address, name: "", pool_created_at: null, base_token_price_usd: null, fdv_usd: null, market_cap_usd: null, volume_usd: {}, reserve_in_usd: reserve } })),
});
/** CoinGecko rows: newest first, unix seconds. */
const ohlcv = (closes: number[], stepS = 3600, endS = 1_800_000_000): OnchainOhlcv => ({
  data: { attributes: { ohlcv_list: closes.map((c, i) => [endS - (closes.length - 1 - i) * stepS, c, c * 1.1, c * 0.9, c, 1000] as [number, number, number, number, number, number]).reverse() } },
});

function fakeSource(series: Record<string, OnchainOhlcv | null>) {
  const calls: string[] = [];
  const src: ChartSource = {
    tokenPools: async (mint) => (calls.push(`pools:${mint}`), series[mint] === undefined ? pools() : pools([`pool-${mint}`, "1000"], [`small-${mint}`, "10"])),
    poolOhlcv: async (pool, timeframe, aggregate, limit, token, ttl) => {
      calls.push(`ohlcv:${pool}:${timeframe}:${aggregate}:${limit}:${token}:${ttl}`);
      const r = series[token];
      if (!r) throw new Error("no data");
      return r;
    },
  };
  return { src, calls };
}

describe("chart helpers", () => {
  it("turns CoinGecko rows into oldest-first candles in ms, dropping bad rows and duplicates", () => {
    const c = toCandles([
      [200, 2, 3, 1, 2.5, 10],
      [100, 1, 2, 0.5, 1.5, -5],
      [150, 0, 0, 0, 0, 0],
      [100, 1, 2, 0.5, 1.5, 7],
    ]);
    expect(c).toEqual([
      { t: 100_000, o: 1, h: 2, l: 0.5, c: 1.5, v: 0 },
      { t: 200_000, o: 2, h: 3, l: 1, c: 2.5, v: 10 },
    ]);
    expect(toCandles(undefined)).toEqual([]);
  });

  it("picks the pool with the most liquidity", () => {
    expect(bestPool(pools(["a", "10"], ["b", "500"], ["c", null]))).toBe("b");
    expect(bestPool(pools())).toBeNull();
    expect(bestPool(null)).toBeNull();
  });

  it("builds a weighted index from 100, starting when every coin has a price", () => {
    const a = [candle(0, 1), candle(H, 1), candle(2 * H, 2), candle(3 * H, 2)];
    // B starts an hour later: the index starts at H.
    const b = [candle(H, 10), candle(3 * H, 5)];
    const line = weightedIndex([
      { weight: 0.3, candles: a },
      { weight: 0.3, candles: b },
    ]);
    expect(line.map((p) => p.t)).toEqual([H, 2 * H, 3 * H]);
    expect(line[0]!.value).toBeCloseTo(100);
    // A doubled, B unchanged (carried forward): 150.
    expect(line[1]!.value).toBeCloseTo(150);
    // A doubled, B halved: 125.
    expect(line[2]!.value).toBeCloseTo(125);
    expect(weightedIndex([{ weight: 1, candles: [] }])).toEqual([]);
  });

  it("re-bases a comparison line on the same times", () => {
    expect(rebaseOnGrid([candle(0, 50), candle(2 * H, 100)], [H, 2 * H])).toEqual([100, 200]);
    expect(rebaseOnGrid([], [H])).toEqual([null]);
  });
});

describe("ChartService", () => {
  it("charts a coin's best pool with the timeframe's OHLCV request, and caches it", async () => {
    const { src, calls } = fakeSource({ [MINT_A]: ohlcv([1, 2, 3]) });
    const charts = new ChartService(src);
    const r = await charts.coin(MINT_A, "1d");
    expect(r.pool).toBe(`pool-${MINT_A}`);
    expect(r.candles.map((c) => c.c)).toEqual([1, 2, 3]);
    expect(r.change).toBeCloseTo(2);
    expect(calls).toContain(`ohlcv:pool-${MINT_A}:hour:1:24:${MINT_A}:300`);
    await charts.coin(MINT_A, "1d");
    expect(calls.filter((c) => c.startsWith("ohlcv"))).toHaveLength(1);
    await charts.coin(MINT_A, "7d");
    await charts.coin(MINT_A, "30d");
    expect(calls).toContain(`ohlcv:pool-${MINT_A}:hour:4:42:${MINT_A}:3600`);
    expect(calls).toContain(`ohlcv:pool-${MINT_A}:day:1:30:${MINT_A}:3600`);
  });

  it("explains a missing pool or missing history in plain words", async () => {
    const { src } = fakeSource({ [MINT_B]: null });
    const charts = new ChartService(src);
    expect(await charts.coin(MINT_A, "7d")).toMatchObject({ candles: [], message: "We couldn't find a trading pool for this coin." });
    expect(await charts.coin(MINT_B, "7d")).toMatchObject({ candles: [], message: "There's no price history for this coin yet." });
  });

  it("builds the basket line against SOL, leaving out coins with no history", async () => {
    const { src } = fakeSource({ [MINT_A]: ohlcv([1, 2], 86_400), [MINT_B]: ohlcv([4, 4], 86_400), [MINT_C]: null, [SOL]: ohlcv([100, 110], 86_400) });
    const charts = new ChartService(src);
    const r = await charts.basket(
      "meme",
      "Meme",
      [
        { symbol: "A", mint: MINT_A, weight: 0.4 },
        { symbol: "B", mint: MINT_B, weight: 0.4 },
        { symbol: "C", mint: MINT_C, weight: 0.2 },
      ],
      "30d",
    );
    expect(r.coins.map((c) => c.included)).toEqual([true, true, false]);
    expect(r.points).toHaveLength(2);
    expect(r.points[0]).toMatchObject({ basket: 100, sol: 100 });
    expect(r.change.basket).toBeCloseTo(0.5);
    expect(r.change.sol).toBeCloseTo(0.1);
    expect(r.message).toBeUndefined();
  });

  it("says so when most of the basket has no history", async () => {
    const { src } = fakeSource({ [MINT_A]: ohlcv([1, 2]), [MINT_B]: null, [SOL]: ohlcv([1, 1]) });
    const r = await new ChartService(src).basket(
      "x",
      "X",
      [
        { symbol: "A", mint: MINT_A, weight: 0.3 },
        { symbol: "B", mint: MINT_B, weight: 0.7 },
      ],
      "7d",
    );
    expect(r.points).toEqual([]);
    expect(r.message).toMatch(/Not enough price history/);
  });
});

describe("GET /chart/*", () => {
  const d = fixtureDeps("solana-meme-coins");
  const { src } = fakeSource({ [MINT_A]: ohlcv([1, 2], 86_400), [MINT_B]: ohlcv([1, 1], 86_400), [SOL]: ohlcv([1, 1], 86_400) });
  const snapshot = {
    updatedAt: "2026-12-13T00:00:00Z",
    baskets: {
      meme: { status: "ok", category: { id: "meme", name: "Meme" }, tokens: [{ symbol: "A", mint: MINT_A, weight: 0.5 }, { symbol: "B", mint: MINT_B, weight: 0.5 }] },
      thin: { status: "insufficient", category: { id: "thin", name: "Thin" }, tokens: [] },
    },
  } as unknown as Snapshot;
  const app = createApp({ ...d, charts: new ChartService(src) }, { current: snapshot } as SnapshotService);

  it("serves coin candles and validates input", async () => {
    const ok = await app.request(`/chart/coin/${MINT_A}?tf=30d`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(((await ok.json()) as { candles: unknown[] }).candles).toHaveLength(2);
    expect((await app.request(`/chart/coin/${MINT_A}?tf=1h`)).status).toBe(400);
    expect((await app.request(`/chart/coin/not-a-mint`)).status).toBe(400);
  });

  it("serves the basket line for buyable baskets only", async () => {
    const r = await app.request("/chart/basket/meme?tf=30d");
    expect(r.status).toBe(200);
    const body = (await r.json()) as { change: { basket: number } };
    expect(body.change.basket).toBeCloseTo(0.5);
    expect((await app.request("/chart/basket/thin")).status).toBe(404);
    expect((await app.request("/chart/basket/meme?tf=1d")).status).toBe(400);
  });

  it("answers 501 when charts are off", async () => {
    const off = createApp(d, { current: snapshot } as SnapshotService);
    expect((await off.request(`/chart/coin/${MINT_A}`)).status).toBe(501);
  });
});
