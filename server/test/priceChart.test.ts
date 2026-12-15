import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CgOhlc, PriceChartSource } from "../src/clients/types.js";
import {
  MAX_LINE_POINTS,
  PRICE_RANGES,
  PriceChartService,
  chartStats,
  downsample,
  ohlcToCandles,
  pricesToPoints,
} from "../src/engine/priceChart.js";
import { HttpError } from "../src/lib/http.js";
import type { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 14);

describe("price chart shaping", () => {
  it("turns /ohlc rows into oldest-first candles, dropping bad and duplicate rows", () => {
    const rows = [
      [T0 + 2 * H, 1.05, 1.5, 1.05, 1.4],
      [T0, 1, 1.2, 0.9, 1.1],
      [T0 + H, 1.1, 1.3, 1.0, 1.05],
      [T0 + H, 9, 9, 9, 9], // duplicate time
      [T0 + 3 * H, 0, 1, 1, 1], // zero price
      [T0 + 4 * H, 1, Number.NaN, 1, 1],
      "junk",
    ] as unknown as CgOhlc;
    const c = ohlcToCandles(rows);
    expect(c.map((x) => x.t)).toEqual([T0, T0 + H, T0 + 2 * H]);
    expect(c[1]).toEqual({ t: T0 + H, o: 1.1, h: 1.3, l: 1.0, c: 1.05 });
    expect(ohlcToCandles(null)).toEqual([]);
  });

  it("widens a wick that sits inside the body", () => {
    expect(ohlcToCandles([[T0, 1, 1.1, 0.95, 1.2]])[0]).toMatchObject({ h: 1.2, l: 0.95 });
  });

  it("thins a line to at most MAX_LINE_POINTS, keeping the first and last price", () => {
    const prices: [number, number][] = Array.from({ length: 2_160 }, (_, i) => [T0 + i * H, 100 + i]);
    const pts = pricesToPoints(prices);
    expect(pts).toHaveLength(MAX_LINE_POINTS);
    expect(pts[0]).toEqual({ t: T0, p: 100 });
    expect(pts.at(-1)).toEqual({ t: T0 + 2_159 * H, p: 2_259 });
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.t).toBeGreaterThan(pts[i - 1]!.t);
    expect(pricesToPoints([[T0 + H, 2], [T0, 1], [T0, 1], [T0 + 2 * H, -1]])).toEqual([
      { t: T0, p: 1 },
      { t: T0 + H, p: 2 },
    ]);
    expect(downsample([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it("reports first, last, high, low and change of the range", () => {
    const candles = ohlcToCandles([
      [T0, 1, 1.2, 0.9, 1.1],
      [T0 + H, 1.1, 1.5, 1.0, 1.4],
    ]);
    expect(chartStats(candles, [])).toEqual({ first: 1, last: 1.4, high: 1.5, low: 0.9, change: expect.closeTo(0.4, 9) });
    expect(chartStats([], [{ t: T0, p: 2 }, { t: T0 + H, p: 3 }, { t: T0 + 2 * H, p: 1 }])).toEqual({ first: 2, last: 1, high: 3, low: 1, change: -0.5 });
    expect(chartStats([], [{ t: T0, p: 2 }])).toBeNull();
  });

  it("uses each range's natural candle size", () => {
    expect(PRICE_RANGES["1d"]).toMatchObject({ days: 1, candleMs: 30 * 60_000 });
    expect(PRICE_RANGES["7d"]).toMatchObject({ days: 7, candleMs: 4 * H });
    expect(PRICE_RANGES["1m"]).toMatchObject({ days: 30, interval: "daily", candleMs: 24 * H });
    expect(PRICE_RANGES["3m"]).toMatchObject({ days: 90, interval: "daily", candleMs: 24 * H });
    expect(PRICE_RANGES["1y"]).toMatchObject({ days: 365, candleMs: 4 * 24 * H });
  });
});

function source(opts: { fail?: number } = {}) {
  const calls: string[] = [];
  const src: PriceChartSource = {
    coinOhlc: async (id, days, interval) => {
      calls.push(`ohlc:${id}:${days}:${interval ?? "auto"}`);
      if (opts.fail) throw new HttpError(opts.fail, "https://cg/ohlc", "");
      return [
        [T0, 1, 1.2, 0.9, 1.1],
        [T0 + H, 1.1, 1.5, 1.0, 1.4],
      ];
    },
    coinPrices: async (id, days) => {
      calls.push(`prices:${id}:${days}`);
      if (opts.fail) throw new HttpError(opts.fail, "https://cg/market_chart", "");
      return { prices: [[T0, 2], [T0 + H, 3]], market_caps: [], total_volumes: [] };
    },
  };
  return { src, calls };
}

describe("PriceChartService", () => {
  it("serves candles and lines for any coin id, cached per range and kind", async () => {
    const s = source();
    const svc = new PriceChartService(s.src);
    const c = await svc.chart("bitcoin", "3m", "candles");
    expect(c).toMatchObject({ id: "bitcoin", range: "3m", kind: "candles", candleMs: 24 * H, points: [] });
    expect(c.candles).toHaveLength(2);
    expect(c.stats?.high).toBe(1.5);
    const l = await svc.chart("bitcoin", "1d", "line");
    expect(l).toMatchObject({ kind: "line", candleMs: 0, candles: [], stats: { first: 2, last: 3, change: 0.5 } });
    await svc.chart("bitcoin", "3m", "candles");
    expect(s.calls).toEqual(["ohlc:bitcoin:90:daily", "prices:bitcoin:1"]);
  });

  it("says plainly when CoinGecko is busy, and doesn't cache that", async () => {
    const s = source({ fail: 429 });
    const svc = new PriceChartService(s.src);
    const r = await svc.chart("bitcoin", "7d", "candles");
    expect(r).toMatchObject({ candles: [], stats: null, message: expect.stringMatching(/busy/) });
    await svc.chart("bitcoin", "7d", "candles");
    expect(s.calls).toHaveLength(2);
    expect((await new PriceChartService(source({ fail: 404 }).src).chart("nope", "1d", "line")).message).toMatch(/no price history/);
  });
});

describe("GET /chart/price/:id", () => {
  const d = fixtureDeps("solana-meme-coins");
  const app = createApp({ ...d, prices: new PriceChartService(source().src) }, { current: null } as unknown as SnapshotService);

  it("validates the coin id, range and kind", async () => {
    expect((await app.request("/chart/price/%20bad")).status).toBe(400);
    expect((await app.request("/chart/price/bitcoin?range=2w")).status).toBe(400);
    expect((await app.request("/chart/price/bitcoin?kind=bars")).status).toBe(400);
  });

  it("returns the chart, defaulting to a 1D line, with a cache header for its range", async () => {
    const r = await app.request("/chart/price/bitcoin");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await r.json()).toMatchObject({ range: "1d", kind: "line" });
    const y = await app.request("/chart/price/bitcoin?range=1y&kind=candles");
    expect(y.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("answers 501 when charts are off", async () => {
    expect((await createApp(d, { current: null } as unknown as SnapshotService).request("/chart/price/bitcoin")).status).toBe(501);
  });
});
