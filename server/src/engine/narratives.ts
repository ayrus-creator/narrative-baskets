import { config } from "../config.js";
import type { MarketDataSource } from "../clients/types.js";
import { type HeatResult, computeHeat, market7dChange, volumeTrend } from "./heat.js";
import { marketChecks } from "./safety.js";
import { type CategoryUniverse, loadExclusionIds, loadUniverse } from "./universe.js";

export type NarrativeFlag = "basketable" | "hot_no_safe_basket";

export interface MarketGateSummary {
  /** Solana tokens passing every market-level gate (asset type, 24h volume, FDV/market cap). */
  passed: number;
  failed: number;
  /** Most common failing gates, by number of tokens. */
  topFailureReasons: { check: string; name: string; count: number }[];
}

export interface NarrativeSummary {
  id: string;
  name: string;
  flag: NarrativeFlag;
  solanaTokenCount: number;
  categoryMarketCapUsd: number | null;
  solanaMarketCapUsd: number;
  topSolanaTokens: string[];
  marketGates: MarketGateSummary;
  heat: HeatResult;
}

export interface NarrativeList {
  marketChange7d: number;
  categoriesScanned: number;
  /** Categories with enough Solana tokens to be considered at all. */
  eligibleCount: number;
  /** Ranked by heat: categories where at least `minTokens` tokens pass the market-level gates. */
  narratives: NarrativeSummary[];
  /** HOT categories with too few tokens passing the market-level gates to form a basket. */
  hotNoSafeBasket: NarrativeSummary[];
  /** Eligible categories omitted: not basketable and not HOT. */
  omittedCount: number;
}

export async function overallMarket7dChange(src: MarketDataSource): Promise<number> {
  return market7dChange(await src.globalMarketCapChart(7));
}

/** Heat for one category: volume trend uses the daily volumes of its top Solana tokens by market cap. */
export async function categoryHeat(src: MarketDataSource, u: CategoryUniverse, marketChange: number): Promise<HeatResult> {
  const top = [...u.solanaTokens]
    .sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0))
    .slice(0, config.universe.heatTopTokensForVolume);
  const charts = await Promise.all(top.map((t) => src.marketChart(t.coinId, config.weights.historyDays).catch(() => null)));
  const vt = volumeTrend(charts.filter((c) => c != null).map((c) => c!.total_volumes));
  return computeHeat(u.solanaTokens.map((t) => t.market), marketChange, vt);
}

/** Run the cheap market-level gates over a category's Solana tokens. */
export function marketGateSummary(u: CategoryUniverse, exclusionIds: Set<string>, topN = 3): MarketGateSummary {
  let passed = 0;
  const byCheck = new Map<string, { name: string; count: number }>();
  for (const t of u.solanaTokens) {
    const failed = marketChecks(t.market, exclusionIds).checks.filter((c) => c.status === "fail");
    if (failed.length === 0) {
      passed++;
      continue;
    }
    for (const c of failed) {
      const e = byCheck.get(c.id) ?? { name: c.name, count: 0 };
      e.count++;
      byCheck.set(c.id, e);
    }
  }
  const topFailureReasons = [...byCheck.entries()]
    .map(([check, e]) => ({ check, name: e.name, count: e.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);
  return { passed, failed: u.solanaTokens.length - passed, topFailureReasons };
}

/** Basketable if enough tokens pass the market gates; otherwise flagged only when HOT; else omitted (null). */
export function classifyNarrative(gates: MarketGateSummary, heat: HeatResult, minTokens: number = config.weights.minTokens): NarrativeFlag | null {
  if (gates.passed >= minTokens) return "basketable";
  if (heat.label === "HOT") return "hot_no_safe_basket";
  return null;
}

export function summarize(u: CategoryUniverse, heat: HeatResult, marketGates: MarketGateSummary, flag: NarrativeFlag): NarrativeSummary {
  const sorted = [...u.solanaTokens].sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0));
  return {
    id: u.category.id,
    name: u.category.name,
    flag,
    solanaTokenCount: u.solanaTokens.length,
    categoryMarketCapUsd: u.category.market_cap,
    solanaMarketCapUsd: u.solanaTokens.reduce((s, t) => s + (t.market.market_cap ?? 0), 0),
    topSolanaTokens: sorted.slice(0, 5).map((t) => t.market.symbol.toUpperCase()),
    marketGates,
    heat,
  };
}

/** Eligible Solana narratives that can form a basket, hottest first, plus HOT ones that cannot. */
export async function listNarratives(
  src: MarketDataSource,
  opts: { onProgress?: (done: number, total: number) => void } = {},
): Promise<NarrativeList> {
  const [universe, marketChange, exclusionIds] = await Promise.all([
    loadUniverse(src, opts),
    overallMarket7dChange(src),
    loadExclusionIds(src),
  ]);
  const eligible = universe.filter((u) => u.eligible);
  const summaries = await Promise.all(
    eligible.map(async (u) => {
      const gates = marketGateSummary(u, exclusionIds);
      const heat = await categoryHeat(src, u, marketChange);
      const flag = classifyNarrative(gates, heat);
      return flag ? summarize(u, heat, gates, flag) : null;
    }),
  );
  const kept = summaries.filter((s): s is NarrativeSummary => s !== null).sort((a, b) => b.heat.score - a.heat.score);
  return {
    marketChange7d: marketChange,
    categoriesScanned: universe.length,
    eligibleCount: eligible.length,
    narratives: kept.filter((s) => s.flag === "basketable"),
    hotNoSafeBasket: kept.filter((s) => s.flag === "hot_no_safe_basket"),
    omittedCount: eligible.length - kept.length,
  };
}
