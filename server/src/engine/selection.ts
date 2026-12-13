import { config } from "../config.js";
import type { MarketDataSource } from "../clients/types.js";
import type { SafetyResult } from "./safety.js";
import { annualizedVol, dailySeries, logReturns } from "./stats.js";
import { type QualityScore, inverseVolWeights, qualityScore } from "./weights.js";

const W = config.weights;

export interface Candidate {
  safety: SafetyResult;
  returns: number[];
  vol: number;
  quality: QualityScore;
}

/** Price history → volatility → quality for the tokens that passed safety, best first. */
export async function rankCandidates(
  src: MarketDataSource,
  safety: SafetyResult[],
): Promise<{ candidates: Candidate[]; noHistory: { safety: SafetyResult; days: number }[] }> {
  const candidates: Candidate[] = [];
  const noHistory: { safety: SafetyResult; days: number }[] = [];
  await Promise.all(
    safety
      .filter((s) => s.passed)
      .map(async (s) => {
        const chart = await src.marketChart(s.token.coinId, W.historyDays).catch(() => null);
        const closes = chart ? dailySeries(chart.prices) : [];
        if (closes.length < 8) {
          noHistory.push({ safety: s, days: closes.length });
          return;
        }
        const returns = logReturns(closes);
        const vol = annualizedVol(returns);
        candidates.push({ safety: s, returns, vol, quality: qualityScore(s.metrics, vol) });
      }),
  );
  candidates.sort((a, b) => b.quality.total - a.quality.total || a.safety.token.coinId.localeCompare(b.safety.token.coinId));
  return { candidates, noHistory };
}

export interface ProvisionalBasket {
  tokens: { coinId: string; symbol: string; weight: number }[];
  unallocatedWeight: number;
}

/**
 * The basket before Jupiter exit quotes: same gates, ranking, caps and weights as buildBasket,
 * minus the exit test (which can still swap out a token). Used to compare themes cheaply.
 */
export async function provisionalBasket(src: MarketDataSource, safety: SafetyResult[], basketUsd: number = config.exitTest.defaultBasketUsd): Promise<ProvisionalBasket | null> {
  const { candidates } = await rankCandidates(src, safety);
  const selected = candidates.slice(0, W.maxTokens);
  if (selected.length < W.minTokens) return null;
  const w = inverseVolWeights(
    selected.map((c) => ({ id: c.safety.token.coinId, annualVol: c.vol, liquidityUsd: c.safety.metrics.bestPoolLiquidityUsd ?? 0, maxWeight: c.safety.metrics.authority?.maxWeight })),
    basketUsd,
  );
  return {
    tokens: selected.map((c) => ({ coinId: c.safety.token.coinId, symbol: c.safety.token.market.symbol.toUpperCase(), weight: w.weights.get(c.safety.token.coinId)! })).sort((a, b) => b.weight - a.weight),
    unallocatedWeight: w.unallocated,
  };
}

/** Shared weight between two baskets: sum over common tokens of the smaller weight. */
export function basketOverlap(a: ProvisionalBasket, b: ProvisionalBasket): number {
  const wb = new Map(b.tokens.map((t) => [t.coinId, t.weight]));
  return a.tokens.reduce((s, t) => s + Math.min(t.weight, wb.get(t.coinId) ?? 0), 0);
}

