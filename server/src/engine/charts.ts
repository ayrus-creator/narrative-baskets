import { config } from "../config.js";
import type { ChartSource, OnchainPools } from "../clients/types.js";
import { TtlCache } from "../lib/cache.js";

/** One OHLCV candle: unix ms, prices in USD, volume in USD. */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type CoinTf = "1d" | "7d" | "30d";
export type BasketTf = "7d" | "30d";

/**
 * Which CoinGecko onchain OHLCV request each chart uses
 * (/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?aggregate=&limit=; hour allows aggregate 1, 4 or 12).
 */
export const TIMEFRAMES: Record<CoinTf, { timeframe: "hour" | "day"; aggregate: number; limit: number; ttlSec: number }> = {
  "1d": { timeframe: "hour", aggregate: 1, limit: 24, ttlSec: config.cacheTtlSec.chart1d },
  "7d": { timeframe: "hour", aggregate: 4, limit: 42, ttlSec: config.cacheTtlSec.chartLong },
  "30d": { timeframe: "day", aggregate: 1, limit: 30, ttlSec: config.cacheTtlSec.chartLong },
};

export const isCoinTf = (v: unknown): v is CoinTf => v === "1d" || v === "7d" || v === "30d";
export const isBasketTf = (v: unknown): v is BasketTf => v === "7d" || v === "30d";

/** The pool with the most liquidity, or null when the token has none. */
export function bestPool(pools: OnchainPools | null | undefined): string | null {
  let best: { address: string; reserve: number } | null = null;
  for (const p of pools?.data ?? []) {
    const reserve = Number(p.attributes.reserve_in_usd ?? 0);
    if (Number.isFinite(reserve) && (!best || reserve > best.reserve)) best = { address: p.attributes.address, reserve };
  }
  return best?.address ?? null;
}

/** CoinGecko's newest-first [s, o, h, l, c, v] rows as oldest-first candles; drops malformed rows. */
export function toCandles(rows: readonly (readonly number[])[] | null | undefined): Candle[] {
  const out: Candle[] = [];
  for (const r of rows ?? []) {
    const [t, o, h, l, c, v] = r.map(Number) as [number, number, number, number, number, number];
    if (![t, o, h, l, c].every((x) => Number.isFinite(x) && x > 0)) continue;
    out.push({ t: t * 1000, o, h, l, c, v: Number.isFinite(v) && v > 0 ? v : 0 });
  }
  out.sort((a, b) => a.t - b.t);
  // One candle per timestamp.
  return out.filter((x, i) => i === 0 || x.t !== out[i - 1]!.t);
}

export interface Series {
  weight: number;
  candles: Candle[];
}

/** Close at or before `t` (the series is oldest-first), or undefined before its first candle. */
function closeAt(candles: Candle[], t: number): number | undefined {
  let lo = 0;
  let hi = candles.length - 1;
  let found: number | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid]!.t <= t) {
      found = candles[mid]!.c;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * A weighted index of closes that starts at 100: at each time on the grid, the weighted average of every
 * series' close divided by its close at the start (missing candles carry the last close forward). The grid
 * starts when every series has a price, so no coin joins part way.
 */
export function weightedIndex(series: Series[]): { t: number; value: number }[] {
  const live = series.filter((s) => s.candles.length > 0 && s.weight > 0);
  if (live.length === 0) return [];
  const start = Math.max(...live.map((s) => s.candles[0]!.t));
  const grid = [...new Set(live.flatMap((s) => s.candles.map((c) => c.t)))].filter((t) => t >= start).sort((a, b) => a - b);
  const total = live.reduce((s, x) => s + x.weight, 0);
  const base = live.map((s) => closeAt(s.candles, start)!);
  return grid.map((t) => ({
    t,
    value: (100 * live.reduce((sum, s, i) => sum + s.weight * (closeAt(s.candles, t)! / base[i]!), 0)) / total,
  }));
}

/** `line` re-based to 100 at the first grid time, read at each grid time (carrying the last close forward). */
export function rebaseOnGrid(candles: Candle[], grid: number[]): (number | null)[] {
  if (candles.length === 0 || grid.length === 0) return grid.map(() => null);
  const base = closeAt(candles, grid[0]!) ?? candles[0]!.c;
  return grid.map((t) => {
    const c = closeAt(candles, t);
    return c == null ? null : (100 * c) / base;
  });
}

export interface CoinChart {
  mint: string;
  tf: CoinTf;
  pool: string | null;
  candles: Candle[];
  /** Change from the first open to the last close, as a fraction. */
  change: number | null;
  /** Plain-English reason when there are no candles. */
  message?: string;
}

export interface BasketChartCoin {
  symbol: string;
  mint: string;
  weight: number;
  /** Has price history in this window (coins without it are left out and the others re-weighted). */
  included: boolean;
}

export interface BasketChart {
  categoryId: string;
  name: string;
  tf: BasketTf;
  points: { t: number; basket: number; sol: number | null }[];
  change: { basket: number | null; sol: number | null };
  coins: BasketChartCoin[];
  message?: string;
}

const NO_DATA = "There's no price history for this coin yet.";

/** Price charts from CoinGecko onchain OHLCV, cached per chart (5 min for 1 day, 1 h for 7 and 30 days). */
export class ChartService {
  private readonly cache = new TtlCache(null);

  constructor(private readonly src: ChartSource) {}

  /** OHLCV candles of the coin's most liquid Solana pool. */
  coin(mint: string, tf: CoinTf): Promise<CoinChart> {
    const spec = TIMEFRAMES[tf];
    return this.cache.wrap(`coin:${mint}:${tf}`, spec.ttlSec, async () => {
      const pool = bestPool(await this.src.tokenPools(mint).catch(() => null));
      if (!pool) return { mint, tf, pool: null, candles: [], change: null, message: "We couldn't find a trading pool for this coin." };
      const r = await this.src.poolOhlcv(pool, spec.timeframe, spec.aggregate, spec.limit, mint, spec.ttlSec).catch(() => null);
      const candles = toCandles(r?.data?.attributes?.ohlcv_list);
      if (candles.length === 0) return { mint, tf, pool, candles, change: null, message: NO_DATA };
      return { mint, tf, pool, candles, change: candles.at(-1)!.c / candles[0]!.o - 1 };
    });
  }

  /** The basket as an index (start = 100) of its coins' weighted closes, with SOL on the same times. */
  basket(categoryId: string, name: string, coins: { symbol: string; mint: string; weight: number }[], tf: BasketTf): Promise<BasketChart> {
    const key = `basket:${categoryId}:${tf}:${coins.map((c) => `${c.mint}=${c.weight.toFixed(4)}`).join(",")}`;
    return this.cache.wrap(key, TIMEFRAMES[tf].ttlSec, async () => {
      const [charts, sol] = await Promise.all([Promise.all(coins.map((c) => this.coin(c.mint, tf))), this.coin(config.swap.solMint, tf)]);
      const rows: BasketChartCoin[] = coins.map((c, i) => ({ ...c, included: charts[i]!.candles.length > 1 }));
      const totalWeight = coins.reduce((s, c) => s + c.weight, 0);
      const includedWeight = rows.reduce((s, c) => s + (c.included ? c.weight : 0), 0);
      const empty = { categoryId, name, tf, points: [], change: { basket: null, sol: null }, coins: rows };
      if (totalWeight <= 0 || includedWeight / totalWeight < 0.5) {
        return { ...empty, message: "Not enough price history for this basket's coins yet." };
      }
      const line = weightedIndex(rows.map((c, i) => ({ weight: c.included ? c.weight : 0, candles: charts[i]!.candles })));
      if (line.length < 2) return { ...empty, message: "Not enough price history for this basket's coins yet." };
      const solLine = rebaseOnGrid(sol.candles, line.map((p) => p.t));
      const points = line.map((p, i) => ({ t: p.t, basket: p.value, sol: solLine[i] ?? null }));
      const lastSol = solLine.at(-1);
      return {
        categoryId,
        name,
        tf,
        points,
        change: { basket: line.at(-1)!.value / 100 - 1, sol: lastSol == null ? null : lastSol / 100 - 1 },
        coins: rows,
      };
    });
  }
}
