import { config } from "../config.js";
import type { CgMarketChart, CgOhlc, PriceChartSource } from "../clients/types.js";
import { HttpError } from "../lib/http.js";
import { TtlCache } from "../lib/cache.js";

/**
 * Price charts of any CoinGecko coin by id (GET /chart/price/:id), on every chain: candles from /coins/{id}/ohlc
 * and a line from /coins/{id}/market_chart. Each range uses CoinGecko's natural candle size:
 * 1D = 48 x 30 min, 7D = 42 x 4 h, 1M = 30 x 1 day, 3M = 90 x 1 day, 1Y = ~92 x 4 days.
 */

export type PriceRange = "1d" | "7d" | "1m" | "3m" | "1y";
export type PriceKind = "line" | "candles";

export const PRICE_RANGES: Record<PriceRange, { days: number; interval?: "daily"; candleMs: number; ttlSec: number }> = {
  "1d": { days: 1, candleMs: 30 * 60_000, ttlSec: config.cacheTtlSec.price1d },
  "7d": { days: 7, candleMs: 4 * 3_600_000, ttlSec: config.cacheTtlSec.price7d },
  "1m": { days: 30, interval: "daily", candleMs: 86_400_000, ttlSec: config.cacheTtlSec.priceLong },
  "3m": { days: 90, interval: "daily", candleMs: 86_400_000, ttlSec: config.cacheTtlSec.priceLong },
  "1y": { days: 365, candleMs: 4 * 86_400_000, ttlSec: config.cacheTtlSec.priceLong },
};

export const isPriceRange = (v: unknown): v is PriceRange => typeof v === "string" && v in PRICE_RANGES;
export const isPriceKind = (v: unknown): v is PriceKind => v === "line" || v === "candles";

/** Most points a line carries (the phone draws one path; more than ~2 per pixel is wasted). */
export const MAX_LINE_POINTS = 180;

/** A candle without volume (CoinGecko /ohlc has none); `t` is the candle's close time in unix ms. */
export interface PriceCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface PricePoint {
  t: number;
  p: number;
}

export interface PriceChart {
  id: string;
  range: PriceRange;
  kind: PriceKind;
  /** Candle length in ms (for the time labels); 0 for a line. */
  candleMs: number;
  candles: PriceCandle[];
  points: PricePoint[];
  /** First and last price, high and low of the range, and the change first to last as a fraction. */
  stats: { first: number; last: number; high: number; low: number; change: number } | null;
  message?: string;
}

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** CoinGecko /ohlc rows as oldest-first candles: malformed rows dropped, one candle per time. */
export function ohlcToCandles(rows: CgOhlc | null | undefined): PriceCandle[] {
  const out: PriceCandle[] = [];
  for (const r of rows ?? []) {
    if (!Array.isArray(r)) continue;
    const [t, o, h, l, c] = r;
    if (![t, o, h, l, c].every(ok)) continue;
    // Some rows come with the wick inside the body; widen it so the candle draws correctly.
    out.push({ t, o, c, h: Math.max(h, o, c), l: Math.min(l, o, c) });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((x, i) => i === 0 || x.t !== out[i - 1]!.t);
}

/** market_chart prices as oldest-first points, thinned to at most `max` (the first and last always kept). */
export function pricesToPoints(prices: CgMarketChart["prices"] | null | undefined, max = MAX_LINE_POINTS): PricePoint[] {
  const all: PricePoint[] = [];
  for (const r of prices ?? []) {
    if (!Array.isArray(r) || !ok(r[0]) || !ok(r[1])) continue;
    all.push({ t: r[0], p: r[1] });
  }
  all.sort((a, b) => a.t - b.t);
  const pts = all.filter((x, i) => i === 0 || x.t !== all[i - 1]!.t);
  return downsample(pts, max);
}

/** Evenly spaced picks from `xs`, at most `max`, always including the first and the last. */
export function downsample<T>(xs: T[], max: number): T[] {
  if (xs.length <= max || max < 2) return xs;
  const out: T[] = [];
  const step = (xs.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(xs[Math.round(i * step)]!);
  return out;
}

/** First, last, high, low and change of the range. */
export function chartStats(candles: PriceCandle[], points: PricePoint[]): PriceChart["stats"] {
  if (candles.length > 0) {
    const first = candles[0]!.o;
    const last = candles.at(-1)!.c;
    let high = -Infinity;
    let low = Infinity;
    for (const c of candles) {
      if (c.h > high) high = c.h;
      if (c.l < low) low = c.l;
    }
    return { first, last, high, low, change: last / first - 1 };
  }
  if (points.length > 1) {
    const first = points[0]!.p;
    const last = points.at(-1)!.p;
    let high = -Infinity;
    let low = Infinity;
    for (const x of points) {
      if (x.p > high) high = x.p;
      if (x.p < low) low = x.p;
    }
    return { first, last, high, low, change: last / first - 1 };
  }
  return null;
}

const NO_HISTORY = "There's no price history for this coin yet.";
const BUSY = "Prices are busy right now. Pull down to try again in a moment.";

/** Charts cached per coin, range and kind (5 min for 1D, 15 min for 7D, 1 h for longer). */
export class PriceChartService {
  private readonly cache = new TtlCache(null);

  constructor(private readonly src: PriceChartSource) {}

  chart(id: string, range: PriceRange, kind: PriceKind): Promise<PriceChart> {
    const spec = PRICE_RANGES[range];
    const empty = { id, range, kind, candleMs: kind === "candles" ? spec.candleMs : 0, candles: [], points: [], stats: null };
    return this.cache
      .wrap(`price:${id}:${range}:${kind}`, spec.ttlSec, async (): Promise<PriceChart> => {
        if (kind === "candles") {
          const candles = ohlcToCandles(await this.src.coinOhlc(id, spec.days, spec.interval, spec.ttlSec));
          if (candles.length === 0) return { ...empty, message: NO_HISTORY };
          return { ...empty, candles, stats: chartStats(candles, []) };
        }
        const points = pricesToPoints((await this.src.coinPrices(id, spec.days, spec.ttlSec)).prices);
        if (points.length < 2) return { ...empty, message: NO_HISTORY };
        return { ...empty, points, stats: chartStats([], points) };
      })
      .catch((e: unknown) => {
        // Not cached: the next request tries CoinGecko again.
        if (e instanceof HttpError && e.status === 404) return { ...empty, message: NO_HISTORY };
        return { ...empty, message: BUSY };
      });
  }
}
