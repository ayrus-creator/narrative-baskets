import { config } from "../config.js";
import type { CgGlobalMarketCapChart, CgMarket } from "../clients/types.js";
import { annualizedVol, clamp01, dailySeries, logReturns, mean } from "./stats.js";

export type HeatLabel = "HOT" | "WARM" | "COOLING";

export interface HeatResult {
  /** A band of `temperature`: HOT (Rising) >= 55, WARM (Steady) >= 30, else COOLING (Fading). */
  label: HeatLabel;
  /** temperature / 100, for sorting. */
  score: number;
  /**
   * One continuous heat scale, 0-100: performance against the Solana ecosystem benchmark over 7 days and 24 hours,
   * the volume trend and breadth. It drives the label and, in the app, the body (giant star down to cold planet).
   */
  temperature: number;
  /** Solana members' combined 24h market-cap change, and the benchmark's (null when unknown). */
  category24hChange: number | null;
  market24hChange: number | null;
  /** Solana members' combined 7d market-cap change, as a fraction. */
  category7dChange: number;
  market7dChange: number;
  /** category7dChange − market7dChange, as a fraction. */
  relativeStrength: number;
  /** Share of the category's Solana tokens up over 7d. */
  breadth: number;
  /** Avg daily volume over the last 7d ÷ avg over the prior days (null if no data). */
  volumeTrend: number | null;
  oneCoin: { flagged: boolean; coinId: string | null; shareOfGain: number };
  tokensMeasured: number;
  /** Each component's 0..1 score (0.5 = level with the benchmark) and the weighted total before the one-coin penalty. */
  components: { relStrength: number; relStrength24h: number; breadth: number; volumeTrend: number; beforePenalty: number };
  /** Median annualized volatility of the top coins' daily returns over the last 30 days (null without history). */
  volatility30d: number | null;
}

/** 24h change of a market row: the windowed field, or the plain one. */
const change24h = (m: CgMarket) => m.price_change_percentage_24h_in_currency ?? m.price_change_percentage_24h ?? null;

/** Combined 24h market-cap change, like aggregate7dChange; null when no coin has a 24h change. */
export function aggregate24hChange(markets: CgMarket[]): number | null {
  let now = 0;
  let before = 0;
  for (const m of markets) {
    const mc = m.market_cap ?? 0;
    const p = change24h(m);
    if (!(mc > 0) || p == null || p <= -100) continue;
    now += mc;
    before += mc / (1 + p / 100);
  }
  return before > 0 ? now / before - 1 : null;
}

/** Median annualized volatility of daily log returns over the last `days` days, across price series. */
export function medianVolatility(priceSeries: [number, number][][], days = 30): number | null {
  const vols = priceSeries
    .map((s) => dailySeries(s).slice(-(days + 1)))
    .filter((c) => c.length >= 8)
    .map((c) => annualizedVol(logReturns(c)))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!vols.length) return null;
  const mid = Math.floor(vols.length / 2);
  return vols.length % 2 ? vols[mid]! : (vols[mid - 1]! + vols[mid]!) / 2;
}

/** A smooth 0..1 score: 0.5 at x = 0, about 0.88 at x = scale, saturating (no hard steps). */
const soft = (x: number, scale: number) => 0.5 + 0.5 * Math.tanh(x / scale);

/** The label band of a temperature (see config.heat.bands). */
export function heatBand(temperature: number): HeatLabel {
  const B = config.heat.bands;
  return temperature >= B.hot ? "HOT" : temperature >= B.warm ? "WARM" : "COOLING";
}

/** Combined 7d market-cap change, reconstructing each coin's market cap 7 days ago from its 7d price change. */
export function aggregate7dChange(markets: CgMarket[]): { change: number; deltas: Map<string, number> } {
  let now = 0;
  let before = 0;
  const deltas = new Map<string, number>();
  for (const m of markets) {
    const mc = m.market_cap ?? 0;
    const p = m.price_change_percentage_7d_in_currency;
    if (!(mc > 0) || p == null || p <= -100) continue;
    const prev = mc / (1 + p / 100);
    now += mc;
    before += prev;
    deltas.set(m.id, mc - prev);
  }
  return { change: before > 0 ? now / before - 1 : 0, deltas };
}

export function market7dChange(chart: CgGlobalMarketCapChart): number {
  const pts = chart.market_cap_chart.market_cap.filter(([, v]) => v > 0);
  if (pts.length < 2) return 0;
  return pts[pts.length - 1]![1] / pts[0]![1] - 1;
}

export function breadth(markets: CgMarket[]): number {
  const known = markets.filter((m) => m.price_change_percentage_7d_in_currency != null);
  if (!known.length) return 0;
  return known.filter((m) => m.price_change_percentage_7d_in_currency! > 0).length / known.length;
}

/** Top contributor's share of the gross positive market-cap gain. Only flagged when the category is up. */
export function oneCoinCheck(deltas: Map<string, number>, categoryChange: number): HeatResult["oneCoin"] {
  let gross = 0;
  let topId: string | null = null;
  let top = 0;
  for (const [id, d] of deltas) {
    if (d <= 0) continue;
    gross += d;
    if (d > top) [top, topId] = [d, id];
  }
  const shareOfGain = gross > 0 ? top / gross : 0;
  return { flagged: categoryChange > 0 && shareOfGain > config.heat.oneCoinShare, coinId: topId, shareOfGain };
}

/**
 * Volume trend from daily total_volumes of several coins: sum per day across coins,
 * then mean of the last 7 days ÷ mean of the earlier days.
 */
export function volumeTrend(volumeSeries: [number, number][][]): number | null {
  const series = volumeSeries.map((s) => dailySeries(s)).filter((s) => s.length >= 14);
  if (!series.length) return null;
  const len = Math.min(...series.map((s) => s.length));
  const summed = Array.from({ length: len }, (_, i) => series.reduce((acc, s) => acc + s[s.length - len + i]!, 0));
  const recent = summed.slice(-7);
  const prior = summed.slice(0, -7);
  const p = mean(prior);
  return p > 0 ? mean(recent) / p : null;
}

/**
 * Heat of a category's Solana coins against the benchmark. `marketChange` is the benchmark's 7d change and
 * `market24h` its 24h change (null: compared with 0). The temperature (0-100) blends, each on a smooth 0..1 scale
 * centred on "level with the benchmark": 7d relative strength, 24h relative strength, the volume trend and breadth.
 * A rally carried by one coin is penalized, and HOT (55+) needs a 7d lead and broad gains, else it is held at 54.
 */
export function computeHeat(
  solanaMarkets: CgMarket[],
  marketChange: number,
  volTrend: number | null,
  market24h: number | null = null,
  volatility30d: number | null = null,
): HeatResult {
  const H = config.heat;
  const { change, deltas } = aggregate7dChange(solanaMarkets);
  const rel = change - marketChange;
  const c24 = aggregate24hChange(solanaMarkets);
  const rel24 = c24 == null ? 0 : c24 - (market24h ?? 0);
  const b = breadth(solanaMarkets);
  const oneCoin = oneCoinCheck(deltas, change);

  const relScore = soft(rel * 100, H.relStrength7dPct);
  const rel24Score = c24 == null ? 0.5 : soft(rel24 * 100, H.relStrength24hPct);
  const volScore = volTrend == null ? 0.5 : soft(volTrend - 1, H.volumeTrendScale);
  const w = H.componentWeights;
  const beforePenalty = relScore * w.relStrength + rel24Score * w.relStrength24h + volScore * w.volumeTrend + b * w.breadth;
  let temperature = 100 * clamp01(oneCoin.flagged ? beforePenalty * H.oneCoinPenalty : beforePenalty);
  // Rising must beat the benchmark over the week and be broad-based.
  if (temperature >= H.bands.hot && (rel <= 0 || b < H.hotMinBreadth)) temperature = H.bands.hot - 1;
  temperature = Math.round(temperature * 10) / 10;

  return {
    label: heatBand(temperature),
    score: temperature / 100,
    temperature,
    category7dChange: change,
    market7dChange: marketChange,
    category24hChange: c24,
    market24hChange: market24h,
    relativeStrength: rel,
    breadth: b,
    volumeTrend: volTrend,
    oneCoin,
    tokensMeasured: deltas.size,
    components: { relStrength: relScore, relStrength24h: rel24Score, breadth: b, volumeTrend: volScore, beforePenalty },
    volatility30d,
  };
}
