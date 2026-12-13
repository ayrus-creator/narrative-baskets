import { config } from "../config.js";
import type { CgGlobalMarketCapChart, CgMarket } from "../clients/types.js";
import { clamp01, dailySeries, mean } from "./stats.js";

export type HeatLabel = "HOT" | "WARM" | "COOLING";

export interface HeatResult {
  label: HeatLabel;
  score: number;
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
  /** Each component's 0..1 score and the weighted total before the one-coin penalty. */
  components: { relStrength: number; breadth: number; volumeTrend: number; beforePenalty: number };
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

export function computeHeat(solanaMarkets: CgMarket[], marketChange: number, volTrend: number | null): HeatResult {
  const H = config.heat;
  const { change, deltas } = aggregate7dChange(solanaMarkets);
  const rel = change - marketChange;
  const b = breadth(solanaMarkets);
  const oneCoin = oneCoinCheck(deltas, change);

  const relScore = clamp01((rel * 100) / H.fullScoreRelStrengthPct);
  const volScore = volTrend == null ? 0.5 : clamp01((volTrend - 1) / (H.fullScoreVolumeTrend - 1));
  const w = H.componentWeights;
  const beforePenalty = relScore * w.relStrength + b * w.breadth + volScore * w.volumeTrend;
  const score = oneCoin.flagged ? beforePenalty * H.oneCoinPenalty : beforePenalty;

  // HOT must beat the market and be broad-based.
  let label: HeatLabel = score >= H.hotMinScore ? "HOT" : score >= H.warmMinScore ? "WARM" : "COOLING";
  if (label === "HOT" && (rel <= 0 || b < H.hotMinBreadth)) label = "WARM";

  return {
    label,
    score,
    category7dChange: change,
    market7dChange: marketChange,
    relativeStrength: rel,
    breadth: b,
    volumeTrend: volTrend,
    oneCoin,
    tokensMeasured: deltas.size,
    components: { relStrength: relScore, breadth: b, volumeTrend: volScore, beforePenalty },
  };
}
