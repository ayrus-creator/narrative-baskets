import { config } from "../config.js";
import { plainFailure, plainReasons } from "./explain.js";
import type { ChainSource, MarketDataSource } from "../clients/types.js";
import { AuthorityInspector, type AuthorityLabel } from "./authority.js";
import { type HeatResult, aggregate24hChange, aggregate7dChange, computeHeat, market7dChange, medianVolatility, volumeTrend } from "./heat.js";
import { type StayingPower, stayingPower } from "./stayingPower.js";
import { type SafetyResult, excludedAssetReason, runSafety } from "./safety.js";
import { type ProvisionalBasket, basketOverlap, provisionalBasket } from "./selection.js";
import { type CategoryUniverse, loadExclusionIds, loadUniverse } from "./universe.js";
import { isSmallOrbit } from "./weights.js";

/**
 * basketable: >= 4 tokens pass every gate (and, in a snapshot, the full basket with exit quotes formed).
 * no_safe_basket: passed the pre-filter but the full basket did not form (e.g. exit tests failed).
 * hot_no_safe_basket: HOT, but fewer than 4 tokens pass the pre-filter.
 * watchlist: almost there: 2-3 tokens pass every gate (not buyable).
 */
export type NarrativeFlag = "basketable" | "no_safe_basket" | "hot_no_safe_basket" | "watchlist";

export interface GateSummary {
  /** Solana tokens passing every non-quote gate: market (asset type, volume, FDV) and onchain (authority, honeypot, liquidity, wash, pool age, holders). */
  passed: number;
  failed: number;
  /** Passing tokens by authority label (bridged / multisig carry a weight cap). */
  passedBy: Record<AuthorityLabel, number>;
  /** Most common failing gates, by number of tokens ("not_evaluated" = outside the onchain candidate budget). */
  topFailureReasons: { check: string; name: string; count: number; /** "12 coins trade too little each day." */ plain: string }[];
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
  /** null when the category's markets were not fetched (scanExcluded off). */
  solanaTokenCount: number | null;
  /** Would have been eligible (enough Solana tokens) had it not been blocklisted; null if not fetched. */
  eligible: boolean | null;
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
  /** How long its runs usually last (a chip; not a promise). */
  staying?: StayingPower;
  /** Basketable themes: the basket before Jupiter exit quotes (null if fewer than 3 tokens have price history). */
  basket?: ProvisionalBasket | null;
  /** A buyable theme of 3 coins ("Small orbit"): same checks and caps, 40% per coin at most. */
  small?: boolean;
  /** Set when another, more specific theme's basket shares >= duplicateMinSharedWeight of this one's weight. */
  duplicate_of?: string;
  /** Shared weight with duplicate_of. */
  sharedWeight?: number;
  /** Snapshot only: the full basket's riskometer and exit cost (fraction, floored at 0). */
  riskometer?: { level: string; basketVolatility: number } | null;
  basketExitCost?: number | null;
  /** Why the full basket did not form (flag no_safe_basket). */
  reason?: string;
  /** Watchlist: symbols of the tokens that pass every gate, and how many a basket needs. */
  passingTokens?: string[];
  needed?: number;
  /** Watchlist (snapshot): every Solana coin's result, for the watchlist detail screen (GET /watchlist/:id). */
  coins?: WatchCoin[];
}

/** One coin of a watchlist theme: whether it passes, its plain sentences, and the checks it fails. */
export interface WatchCoin {
  coinId: string;
  symbol: string;
  name: string;
  mint: string;
  priceUsd: number | null;
  passed: boolean;
  /** One plain sentence per check. */
  plain: string[];
  failures: { check: string; short: string; plain: string }[];
}

/** Short reason per check, for grouping and warnings ("pool too small"). */
const SHORT_REASON: Record<string, string> = {
  asset_type: "it's a stablecoin or wrapped token",
  volume_24h: "it trades too little",
  fdv_mcap: "too many coins are still locked",
  authorities: "someone can still mint or freeze it",
  honeypot: "flagged as a honeypot",
  liquidity: "pool too small",
  wash_trading: "trading looks inflated",
  pool_age: "too new",
  holders: "owned mostly by its top 10 holders",
  exit_impact: "too costly to sell",
  history: "not enough price history",
  not_evaluated: "not checked (only the largest coins get on-chain checks)",
};
export const shortReason = (check: string) => SHORT_REASON[check] ?? check.replace(/_/g, " ");

export function watchCoins(results: SafetyResult[]): WatchCoin[] {
  return results.map((r) => {
    const plain = plainReasons(r.checks, r.metrics);
    const failures = r.checks.flatMap((c, i) => (c.status === "fail" ? [{ check: c.id, short: shortReason(c.id), plain: plain[i]! }] : []));
    if (!r.passed && failures.length === 0) failures.push({ check: "not_evaluated", short: shortReason("not_evaluated"), plain: "Not checked: only the largest coins in a theme get on-chain checks." });
    const m = r.token.market;
    return { coinId: m.id, symbol: m.symbol.toUpperCase(), name: m.name, mint: r.token.mint, priceUsd: m.current_price ?? null, passed: r.passed, plain, failures };
  });
}

export interface NarrativeList {
  marketChange7d: number;
  categoriesScanned: number;
  /** Categories removed by the reviewed blocklist (not narratives), with the reason. */
  excluded: ExcludedCategory[];
  /** Non-blocklisted categories with enough Solana tokens to be considered at all. */
  eligibleCount: number;
  /** Ranked by heat: categories where at least `minTokens` tokens pass every non-quote gate. Includes duplicates (marked duplicate_of). */
  narratives: NarrativeSummary[];
  /** How many of `narratives` are duplicates. */
  duplicateCount: number;
  /** HOT categories with too few tokens passing every non-quote gate to form a basket. */
  hotNoSafeBasket: NarrativeSummary[];
  /** Snapshot only: themes that passed the pre-filter but whose full basket (with exit quotes) did not form. */
  noSafeBasket?: NarrativeSummary[];
  /** Almost-there themes: 2-3 tokens pass every gate (a basket needs 4). Not buyable. Hottest first. */
  watchlist: NarrativeSummary[];
  /** Eligible categories omitted: not basketable, not HOT, not on the watchlist. */
  omittedCount: number;
}

export async function overallMarket7dChange(src: MarketDataSource): Promise<number> {
  return market7dChange(await src.globalMarketCapChart(7));
}

export type HeatBenchmark = (typeof config.heat)["benchmark"];

/** 7d change of the chosen benchmark (see config.heat.benchmark). */
export async function benchmark7dChange(src: MarketDataSource, benchmark: HeatBenchmark = config.heat.benchmark): Promise<number> {
  if (benchmark === "global") return overallMarket7dChange(src);
  const [rows, exclusionIds] = await Promise.all([src.categoryMarkets("solana-ecosystem"), loadExclusionIds(src)]);
  if (benchmark === "sol") {
    const sol = rows.find((r) => r.id === "solana");
    if (sol?.price_change_percentage_7d_in_currency == null) throw new Error("SOL 7d change unavailable");
    return sol.price_change_percentage_7d_in_currency / 100;
  }
  return aggregate7dChange(rows.filter((r) => !excludedAssetReason(r, exclusionIds))).change;
}

/** The benchmark's 7d and 24h changes (24h: null for "global", which has no 24h series here). */
export interface Benchmark {
  change7d: number;
  change24h: number | null;
}

export async function benchmarkChanges(src: MarketDataSource, benchmark: HeatBenchmark = config.heat.benchmark): Promise<Benchmark> {
  if (benchmark === "global") return { change7d: await overallMarket7dChange(src), change24h: null };
  const [rows, exclusionIds] = await Promise.all([src.categoryMarkets("solana-ecosystem"), loadExclusionIds(src)]);
  if (benchmark === "sol") {
    const sol = rows.find((r) => r.id === "solana");
    if (sol?.price_change_percentage_7d_in_currency == null) throw new Error("SOL 7d change unavailable");
    const d1 = sol.price_change_percentage_24h_in_currency ?? sol.price_change_percentage_24h;
    return { change7d: sol.price_change_percentage_7d_in_currency / 100, change24h: d1 == null ? null : d1 / 100 };
  }
  const kept = rows.filter((r) => !excludedAssetReason(r, exclusionIds));
  return { change7d: aggregate7dChange(kept).change, change24h: aggregate24hChange(kept) };
}

/**
 * Heat for one category: volume trend and 30-day volatility use the daily charts of its top Solana tokens by
 * market cap. `marketChange`: the benchmark (a bare number is its 7d change, with no 24h).
 */
export async function categoryHeat(src: MarketDataSource, u: CategoryUniverse, marketChange: number | Benchmark): Promise<HeatResult> {
  const bench = typeof marketChange === "number" ? { change7d: marketChange, change24h: null } : marketChange;
  const top = [...u.solanaTokens]
    .sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0))
    .slice(0, config.universe.heatTopTokensForVolume);
  const charts = await Promise.all(top.map((t) => src.marketChart(t.coinId, config.weights.historyDays).catch(() => null)));
  const got = charts.filter((c) => c != null);
  const vt = volumeTrend(got.map((c) => c!.total_volumes));
  const vol = medianVolatility(got.map((c) => c!.prices));
  return computeHeat(u.solanaTokens.map((t) => t.market), bench.change7d, vt, bench.change24h, vol);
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
    .map(([check, e]) => ({ check, name: e.name, count: e.count, plain: plainFailure(check, e.count) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);
  return { passed, failed: results.length - passed, passedBy, topFailureReasons };
}

/**
 * Mark overlapping themes. Themes are visited from fewest Solana tokens (most specific) to most;
 * each one is a duplicate of the kept theme it shares the most weight with, if that share is at
 * least `minShared`; otherwise it is kept. Mutates and returns the summaries.
 */
export function markDuplicates(summaries: NarrativeSummary[], minShared: number = config.narratives.duplicateMinSharedWeight): NarrativeSummary[] {
  for (const s of summaries) {
    delete s.duplicate_of;
    delete s.sharedWeight;
  }
  const order = summaries
    .filter((s) => s.basket)
    .sort((a, b) => a.solanaTokenCount - b.solanaTokenCount || b.heat.score - a.heat.score || a.id.localeCompare(b.id));
  const kept: NarrativeSummary[] = [];
  for (const s of order) {
    let best: { id: string; shared: number } | null = null;
    for (const k of kept) {
      const shared = basketOverlap(s.basket!, k.basket!);
      if (shared >= minShared && (!best || shared > best.shared)) best = { id: k.id, shared };
    }
    if (best) {
      s.duplicate_of = best.id;
      s.sharedWeight = best.shared;
    } else kept.push(s);
  }
  return summaries;
}

/** Basketable if enough tokens pass every non-quote gate; otherwise flagged only when HOT; else omitted (null). */
export function classifyNarrative(gates: GateSummary, heat: HeatResult, minTokens: number = config.weights.minTokens): NarrativeFlag | null {
  if (gates.passed >= minTokens) return "basketable";
  if (heat.label === "HOT") return "hot_no_safe_basket";
  return null;
}

/** 1..(minTokens-1) tokens passing every gate: a Forming planet (viewable, not buyable). */
export function onWatchlist(passed: number, minTokens: number = config.weights.minTokens): boolean {
  return passed >= config.narratives.watchlistMinTokens && passed < minTokens;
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
    staying: stayingPower({
      id: u.category.id,
      name: u.category.name,
      categoryMarketCapUsd: u.category.market_cap,
      volatility30d: heat.volatility30d,
    }),
  };
}

export interface ListOptions {
  onProgress?: (phase: "categories" | "gates", done: number, total: number) => void;
  /** Chain reads for the authority gate. Without it, any authority CoinGecko does not report as revoked fails. */
  chain?: ChainSource | AuthorityInspector;
  now?: number;
  /** Heat benchmark; defaults to config.heat.benchmark. */
  benchmark?: HeatBenchmark;
  /** Also fetch blocklisted categories' markets, to report their token counts (costs ~530 API calls). */
  scanExcluded?: boolean;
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
    loadUniverse(src, {
      onProgress: (d, t) => opts.onProgress?.("categories", d, t),
      skip: opts.scanExcluded ? undefined : (id) => categoryExclusion(id) !== null,
    }),
    benchmarkChanges(src, opts.benchmark),
    loadExclusionIds(src),
  ]);
  const authority = opts.chain instanceof AuthorityInspector ? opts.chain : opts.chain ? new AuthorityInspector(opts.chain) : undefined;

  const excluded: ExcludedCategory[] = [];
  const eligible: CategoryUniverse[] = [];
  for (const u of universe) {
    const ex = categoryExclusion(u.category.id);
    if (ex) {
      excluded.push({
        id: u.category.id, name: u.category.name, reason: ex.reason,
        solanaTokenCount: opts.scanExcluded ? u.solanaTokens.length : null,
        eligible: opts.scanExcluded ? u.eligible : null,
      });
    }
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
      const out: NarrativeSummary[] = [];
      if (flag) {
        const summary = summarize(u, heat, gates, flag);
        if (flag === "basketable") {
          summary.basket = await provisionalBasket(src, results);
          if (summary.basket) summary.small = isSmallOrbit(summary.basket.tokens.length);
        }
        out.push(summary);
      }
      if (onWatchlist(gates.passed)) {
        out.push({
          ...summarize(u, heat, gates, "watchlist"),
          passingTokens: results.filter((r) => r.passed).map((r) => r.token.market.symbol.toUpperCase()),
          needed: config.weights.minTokens,
          coins: watchCoins(results),
        });
      }
      return out;
    }),
  );
  const all = summaries.flat().sort((a, b) => b.heat.score - a.heat.score);
  const watchlist = all.filter((s) => s.flag === "watchlist");
  const kept = all.filter((s) => s.flag !== "watchlist");
  const listed = new Set([...kept, ...watchlist].map((s) => s.id));
  const basketable = markDuplicates(kept.filter((s) => s.flag === "basketable"));
  return {
    marketChange7d: marketChange.change7d,
    categoriesScanned: universe.length,
    excluded,
    eligibleCount: eligible.length,
    narratives: basketable,
    duplicateCount: basketable.filter((s) => s.duplicate_of).length,
    hotNoSafeBasket: kept.filter((s) => s.flag === "hot_no_safe_basket"),
    watchlist,
    omittedCount: eligible.length - listed.size,
  };
}
