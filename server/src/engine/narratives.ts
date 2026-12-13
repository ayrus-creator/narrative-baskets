import { config } from "../config.js";
import type { ChainSource, MarketDataSource } from "../clients/types.js";
import { AuthorityInspector, type AuthorityLabel } from "./authority.js";
import { type HeatResult, computeHeat, market7dChange, volumeTrend } from "./heat.js";
import { type SafetyResult, runSafety } from "./safety.js";
import { type CategoryUniverse, loadExclusionIds, loadUniverse } from "./universe.js";

export type NarrativeFlag = "basketable" | "hot_no_safe_basket";

export interface GateSummary {
  /** Solana tokens passing every non-quote gate: market (asset type, volume, FDV) and onchain (authority, honeypot, liquidity, wash, pool age, holders). */
  passed: number;
  failed: number;
  /** Passing tokens by authority label (bridged / multisig carry a weight cap). */
  passedBy: Record<AuthorityLabel, number>;
  /** Most common failing gates, by number of tokens ("not_evaluated" = outside the onchain candidate budget). */
  topFailureReasons: { check: string; name: string; count: number }[];
}

/** Why a category is not a narrative (from config.categoryFilter), or null. */
export function categoryExclusion(id: string): { reason: string; pattern: string } | null {
  const F = config.categoryFilter;
  if (F.allow.some((a) => a.id === id)) return null;
  const hit = F.block.find((b) => new RegExp(b.pattern).test(id));
  return hit ? { reason: hit.reason, pattern: hit.pattern } : null;
}

export interface ExcludedCategory {
  id: string;
  name: string;
  reason: string;
  solanaTokenCount: number;
  /** Would have been eligible (enough Solana tokens) had it not been blocklisted. */
  eligible: boolean;
}

export interface NarrativeSummary {
  id: string;
  name: string;
  flag: NarrativeFlag;
  solanaTokenCount: number;
  categoryMarketCapUsd: number | null;
  solanaMarketCapUsd: number;
  topSolanaTokens: string[];
  gates: GateSummary;
  heat: HeatResult;
}

export interface NarrativeList {
  marketChange7d: number;
  categoriesScanned: number;
  /** Categories removed by the reviewed blocklist (not narratives), with the reason. */
  excluded: ExcludedCategory[];
  /** Non-blocklisted categories with enough Solana tokens to be considered at all. */
  eligibleCount: number;
  /** Ranked by heat: categories where at least `minTokens` tokens pass every non-quote gate. */
  narratives: NarrativeSummary[];
  /** HOT categories with too few tokens passing every non-quote gate to form a basket. */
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

/** Summarize gate results for a category. */
export function gateSummary(results: SafetyResult[], topN = 3): GateSummary {
  let passed = 0;
  const passedBy: Record<AuthorityLabel, number> = { revoked: 0, bridged: 0, multisig: 0 };
  const byCheck = new Map<string, { name: string; count: number }>();
  const bump = (id: string, name: string) => {
    const e = byCheck.get(id) ?? { name, count: 0 };
    e.count++;
    byCheck.set(id, e);
  };
  for (const r of results) {
    if (r.passed) {
      passed++;
      passedBy[r.metrics.authority?.label ?? "revoked"]++;
      continue;
    }
    const failed = r.checks.filter((c) => c.status === "fail");
    if (failed.length === 0) bump("not_evaluated", "Not evaluated (outside onchain candidate budget)");
    for (const c of failed) bump(c.id, c.name);
  }
  const topFailureReasons = [...byCheck.entries()]
    .map(([check, e]) => ({ check, name: e.name, count: e.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);
  return { passed, failed: results.length - passed, passedBy, topFailureReasons };
}

/** Basketable if enough tokens pass every non-quote gate; otherwise flagged only when HOT; else omitted (null). */
export function classifyNarrative(gates: GateSummary, heat: HeatResult, minTokens: number = config.weights.minTokens): NarrativeFlag | null {
  if (gates.passed >= minTokens) return "basketable";
  if (heat.label === "HOT") return "hot_no_safe_basket";
  return null;
}

export function summarize(u: CategoryUniverse, heat: HeatResult, gates: GateSummary, flag: NarrativeFlag): NarrativeSummary {
  const sorted = [...u.solanaTokens].sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0));
  return {
    id: u.category.id,
    name: u.category.name,
    flag,
    solanaTokenCount: u.solanaTokens.length,
    categoryMarketCapUsd: u.category.market_cap,
    solanaMarketCapUsd: u.solanaTokens.reduce((s, t) => s + (t.market.market_cap ?? 0), 0),
    topSolanaTokens: sorted.slice(0, 5).map((t) => t.market.symbol.toUpperCase()),
    gates,
    heat,
  };
}

export interface ListOptions {
  onProgress?: (phase: "categories" | "gates", done: number, total: number) => void;
  /** Chain reads for the authority gate. Without it, any authority CoinGecko does not report as revoked fails. */
  chain?: ChainSource | AuthorityInspector;
  now?: number;
}

/**
 * Eligible Solana narratives that can form a basket, hottest first, plus HOT ones that cannot.
 * Blocklisted categories are dropped first. Every remaining eligible category then runs the full
 * safety pipeline except the Jupiter quote: market gates for all tokens, onchain gates (authority
 * classification included) for the top candidates. API responses are cached per token, so a token
 * shared by many categories is fetched once.
 */
export async function listNarratives(src: MarketDataSource, opts: ListOptions = {}): Promise<NarrativeList> {
  const [universe, marketChange, exclusionIds] = await Promise.all([
    loadUniverse(src, { onProgress: (d, t) => opts.onProgress?.("categories", d, t) }),
    overallMarket7dChange(src),
    loadExclusionIds(src),
  ]);
  const authority = opts.chain instanceof AuthorityInspector ? opts.chain : opts.chain ? new AuthorityInspector(opts.chain) : undefined;

  const excluded: ExcludedCategory[] = [];
  const eligible: CategoryUniverse[] = [];
  for (const u of universe) {
    const ex = categoryExclusion(u.category.id);
    if (ex) excluded.push({ id: u.category.id, name: u.category.name, reason: ex.reason, solanaTokenCount: u.solanaTokens.length, eligible: u.eligible });
    else if (u.eligible) eligible.push(u);
  }

  let done = 0;
  const summaries = await Promise.all(
    eligible.map(async (u) => {
      const [results, heat] = await Promise.all([
        runSafety(src, u.solanaTokens, { exclusionIds, authority, now: opts.now }),
        categoryHeat(src, u, marketChange),
      ]);
      opts.onProgress?.("gates", ++done, eligible.length);
      const gates = gateSummary(results);
      const flag = classifyNarrative(gates, heat);
      return flag ? summarize(u, heat, gates, flag) : null;
    }),
  );
  const kept = summaries.filter((s): s is NarrativeSummary => s !== null).sort((a, b) => b.heat.score - a.heat.score);
  return {
    marketChange7d: marketChange,
    categoriesScanned: universe.length,
    excluded,
    eligibleCount: eligible.length,
    narratives: kept.filter((s) => s.flag === "basketable"),
    hotNoSafeBasket: kept.filter((s) => s.flag === "hot_no_safe_basket"),
    omittedCount: eligible.length - kept.length,
  };
}
