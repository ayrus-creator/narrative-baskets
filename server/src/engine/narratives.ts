import { config } from "../config.js";
import type { MarketDataSource } from "../clients/types.js";
import { type HeatResult, computeHeat, market7dChange, volumeTrend } from "./heat.js";
import { type CategoryUniverse, loadUniverse } from "./universe.js";

export interface NarrativeSummary {
  id: string;
  name: string;
  solanaTokenCount: number;
  categoryMarketCapUsd: number | null;
  solanaMarketCapUsd: number;
  topSolanaTokens: string[];
  heat: HeatResult;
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

export function summarize(u: CategoryUniverse, heat: HeatResult): NarrativeSummary {
  const sorted = [...u.solanaTokens].sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0));
  return {
    id: u.category.id,
    name: u.category.name,
    solanaTokenCount: u.solanaTokens.length,
    categoryMarketCapUsd: u.category.market_cap,
    solanaMarketCapUsd: u.solanaTokens.reduce((s, t) => s + (t.market.market_cap ?? 0), 0),
    topSolanaTokens: sorted.slice(0, 5).map((t) => t.market.symbol.toUpperCase()),
    heat,
  };
}

/** Every eligible Solana narrative with heat, hottest first. */
export async function listNarratives(
  src: MarketDataSource,
  opts: { onProgress?: (done: number, total: number) => void } = {},
): Promise<{ marketChange7d: number; narratives: NarrativeSummary[]; categoriesScanned: number }> {
  const [universe, marketChange] = await Promise.all([loadUniverse(src, opts), overallMarket7dChange(src)]);
  const eligible = universe.filter((u) => u.eligible);
  const narratives = await Promise.all(eligible.map(async (u) => summarize(u, await categoryHeat(src, u, marketChange))));
  narratives.sort((a, b) => b.heat.score - a.heat.score);
  return { marketChange7d: marketChange, narratives, categoriesScanned: universe.length };
}
