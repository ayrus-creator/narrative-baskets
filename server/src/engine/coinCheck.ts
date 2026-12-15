import { config } from "../config.js";
import type { CgCoinListEntry, CgMarket, ChainSource, CoinLookupSource, MarketDataSource, QuoteSource } from "../clients/types.js";
import { TtlCache } from "../lib/cache.js";
import type { Snapshot } from "../snapshot.js";
import { AuthorityInspector } from "./authority.js";
import { exitCheck, maxImpactFor } from "./basket.js";
import { plainReasons } from "./explain.js";
import { exitTest } from "./exitTest.js";
import { type CheckResult, runSafety } from "./safety.js";
import { buildSolanaMintMap, loadExclusionIds } from "./universe.js";

/** Search results per page, and the most matches kept for one query (one /coins/markets call prices them all). */
export const SEARCH_PAGE = 25;
export const SEARCH_MAX = 250;
const pctFraction = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : v / 100);

export interface SearchHit {
  id: string;
  name: string;
  symbol: string;
  thumb: string | null;
  marketCapRank: number | null;
  priceUsd: number | null;
  change24h: number | null;
  /** Solana mint, or null when the coin has no Solana address (price and chart only, no orbit). */
  mint: string | null;
  onSolana: boolean;
}

export interface SearchPage {
  query: string;
  results: SearchHit[];
  page: number;
  perPage: number;
  /** Every match found, across all pages. */
  total: number;
  hasMore: boolean;
  /** True when CoinGecko was busy and these are the last good results for this query. */
  stale?: boolean;
}

/** CoinGecko was busy (rate limit) or down, and there are no earlier results to fall back on. */
export class SearchBusyError extends Error {
  constructor() {
    super("Search is busy right now. Try again in a few seconds.");
  }
}

interface Candidate {
  id: string;
  name: string;
  symbol: string;
  rank: number | null;
  thumb: string | null;
}

/**
 * How well a /coins/list entry matches `q` (lower case): 0 exact symbol or name, 1 symbol starts with it,
 * 2 name starts with it, 3 a word of the name starts with it, 4 name or id contains it; null = no match.
 */
export function matchScore(c: { id: string; name: string; symbol: string }, q: string): number | null {
  const sym = c.symbol.toLowerCase();
  const name = c.name.toLowerCase();
  if (sym === q || name === q) return 0;
  if (sym.startsWith(q)) return 1;
  if (name.startsWith(q)) return 2;
  if (name.split(/[\s\-_.()]+/).some((w) => w.startsWith(q))) return 3;
  if (name.includes(q) || c.id.includes(q)) return 4;
  return null;
}

/** By market cap rank (unranked last); among unranked, coins with a price first; otherwise as found. */
export function byRank(a: SearchHit & { order: number }, b: SearchHit & { order: number }): number {
  const ra = a.marketCapRank ?? Number.POSITIVE_INFINITY;
  const rb = b.marketCapRank ?? Number.POSITIVE_INFINITY;
  if (ra !== rb) return ra - rb;
  const pa = a.priceUsd == null ? 1 : 0;
  const pb = b.priceUsd == null ? 1 : 0;
  return pa - pb || a.order - b.order;
}

const mintMaps = new WeakMap<object, Map<string, string>>();

export interface CoinCheck {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  mint: string | null;
  onSolana: boolean;
  priceUsd: number | null;
  change: { h24: number | null; d7: number | null; d30: number | null };
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  /** null when the coin isn't on Solana (nothing to check). */
  verdict: {
    basketSafe: boolean;
    /** "Orbit-safe" / "Can't hold orbit", and one plain sentence why. */
    title: string;
    summary: string;
    checks: (CheckResult & { plain: string })[];
    exitTestUsd: number;
  } | null;
  /** Buyable themes whose current basket holds this coin. */
  themes: { id: string; name: string }[];
  checkedAt: string;
  message?: string;
}

export class CoinNotFoundError extends Error {}

/** Shown on the coin screen instead of the orbit verdict for coins without a Solana mint. */
export const NOT_ON_SOLANA = "Not on Solana, so it can't join an orbit. Price and chart only.";

/**
 * "Check any coin": CoinGecko search, and the basket engine's safety gates plus a $100 exit quote run on one coin.
 * Results are cached for 10 min (search) and 5 min (coin checks).
 */
export class CoinService {
  private readonly cache = new TtlCache(null, () => this.now());
  private readonly authority: AuthorityInspector;

  constructor(
    private readonly lookup: CoinLookupSource,
    private readonly src: MarketDataSource,
    private readonly jup: QuoteSource,
    chain: ChainSource,
    private readonly now: () => number = Date.now,
  ) {
    this.authority = new AuthorityInspector(chain);
  }

  /** Last good results per query, for when CoinGecko is rate-limiting (at most 300 queries kept). */
  private readonly stale = new Map<string, { hits: SearchHit[]; at: number }>();

  private async mints(list?: CgCoinListEntry[]): Promise<Map<string, string>> {
    const l = list ?? (await this.src.coinList());
    let m = mintMaps.get(l);
    if (!m) {
      m = buildSolanaMintMap(l);
      mintMaps.set(l, m);
    }
    return m;
  }

  /**
   * Every CoinGecko coin matching `query`, on any chain: CoinGecko /search (its best 25, with ranks and logos),
   * then the other name and symbol matches from /coins/list, priced in one /coins/markets call and ordered by
   * market cap rank. `page` is 1-based, SEARCH_PAGE results each.
   */
  async search(query: string, page = 1): Promise<SearchPage> {
    const q = query.trim().toLowerCase();
    let hits: SearchHit[];
    let stale = false;
    try {
      hits = await this.cache.wrap(`search:${q}`, config.cacheTtlSec.search, () => this.allMatches(q));
      this.remember(q, hits);
    } catch {
      const last = this.stale.get(q);
      if (!last || this.now() - last.at > config.cacheTtlSec.searchStale * 1000) throw new SearchBusyError();
      hits = last.hits;
      stale = true;
    }
    const p = Math.max(1, Math.floor(page));
    const results = hits.slice((p - 1) * SEARCH_PAGE, p * SEARCH_PAGE);
    return {
      query: q,
      results,
      page: p,
      perPage: SEARCH_PAGE,
      total: hits.length,
      hasMore: p * SEARCH_PAGE < hits.length,
      ...(stale ? { stale } : {}),
    };
  }

  private remember(q: string, hits: SearchHit[]) {
    this.stale.delete(q);
    this.stale.set(q, { hits, at: this.now() });
    if (this.stale.size > 300) this.stale.delete(this.stale.keys().next().value!);
  }

  private async allMatches(q: string): Promise<SearchHit[]> {
    // The search itself must work; the coin list (cached a day) only adds more matches and the Solana mints.
    const [res, list] = await Promise.all([this.lookup.search(q), this.src.coinList().catch(() => [] as CgCoinListEntry[])]);
    const mints = await this.mints(list);
    const seen = new Set<string>();
    const candidates: Candidate[] = [];
    for (const c of res.coins ?? []) {
      if (seen.has(c.id) || candidates.length >= SEARCH_MAX) continue;
      seen.add(c.id);
      candidates.push({ id: c.id, name: c.name, symbol: c.symbol, rank: c.market_cap_rank ?? null, thumb: c.thumb ?? null });
    }
    const more = list
      .filter((c) => !seen.has(c.id))
      .map((c) => ({ c, score: matchScore(c, q) }))
      .filter((x): x is { c: CgCoinListEntry; score: number } => x.score != null)
      .sort((a, b) => a.score - b.score || a.c.name.length - b.c.name.length)
      .slice(0, SEARCH_MAX - candidates.length);
    for (const { c } of more) candidates.push({ id: c.id, name: c.name, symbol: c.symbol, rank: null, thumb: null });
    if (candidates.length === 0) return [];

    const markets = await this.lookup.marketsByIds(candidates.map((c) => c.id)).catch(() => [] as CgMarket[]);
    const byId = new Map(markets.map((m) => [m.id, m]));
    return candidates
      .map((c, order) => {
        const m = byId.get(c.id);
        const mint = mints.get(c.id) ?? null;
        return {
          order,
          id: c.id,
          name: c.name,
          symbol: c.symbol.toUpperCase(),
          thumb: c.thumb ?? m?.image ?? null,
          marketCapRank: c.rank ?? m?.market_cap_rank ?? null,
          priceUsd: m?.current_price ?? null,
          change24h: pctFraction(m?.price_change_percentage_24h_in_currency ?? m?.price_change_percentage_24h),
          mint,
          onSolana: mint != null,
        };
      })
      .sort(byRank)
      .map(({ order: _order, ...h }) => h);
  }

  /** Price data and the safety verdict of one coin. `snapshot` names the buyable themes that hold it. */
  async check(id: string, snapshot: Snapshot | null): Promise<CoinCheck> {
    const result = await this.cache.wrap(`coin:${id}`, config.cacheTtlSec.coinLookup, () => this.runCheck(id));
    return { ...result, themes: snapshot ? themesHolding(snapshot, id) : [] };
  }

  private async runCheck(id: string): Promise<CoinCheck> {
    const [markets, mints] = await Promise.all([this.lookup.marketsByIds([id]), this.mints()]);
    const m = markets.find((x) => x.id === id);
    if (!m) throw new CoinNotFoundError(`We couldn't find the coin "${id}".`);
    const mint = mints.get(id) ?? null;
    const base: CoinCheck = {
      id,
      name: m.name,
      symbol: m.symbol.toUpperCase(),
      image: m.image ?? null,
      mint,
      onSolana: mint != null,
      priceUsd: m.current_price ?? null,
      change: {
        h24: pctFraction(m.price_change_percentage_24h_in_currency ?? m.price_change_percentage_24h),
        d7: pctFraction(m.price_change_percentage_7d_in_currency),
        d30: pctFraction(m.price_change_percentage_30d_in_currency),
      },
      marketCapUsd: m.market_cap ?? null,
      volume24hUsd: m.total_volume ?? null,
      verdict: null,
      themes: [],
      checkedAt: new Date(this.now()).toISOString(),
    };
    if (!mint) return { ...base, message: NOT_ON_SOLANA };

    const exclusionIds = await loadExclusionIds(this.src);
    const [safety] = await runSafety(this.src, [{ coinId: id, mint, market: m }], {
      exclusionIds,
      authority: this.authority,
      maxCandidates: 1,
      now: this.now(),
    });
    const s = safety!;
    const usd = config.exitTest.defaultBasketUsd;
    const maxImpact = maxImpactFor(s);
    // Decimals come from the onchain checks; when those were skipped, read the mint account.
    const decimals = s.metrics.decimals ?? (await this.authority.chain.mintAuthorities(mint).then((x) => x?.decimals, () => undefined));
    const exit =
      decimals == null
        ? { passed: false, reason: "couldn't read the coin's decimals", quote: { usdIn: usd, usdOut: null, priceImpact: null, exitCost: null, route: [] } }
        : await exitTest(this.jup, mint, usd, m.current_price ?? 0, decimals, false, maxImpact);
    const checks = [...s.checks, exitCheck(exit, maxImpact)];
    const plain = plainReasons(checks, s.metrics, { exit });
    const basketSafe = checks.every((c) => c.status === "pass");
    const failed = checks.filter((c) => c.status !== "pass").length;
    return {
      ...base,
      verdict: {
        basketSafe,
        title: basketSafe ? "Orbit-safe" : "Can't hold orbit",
        summary: basketSafe
          ? `Passes all ${checks.length} safety checks, including selling $${usd} for USDC.`
          : `${failed} of ${checks.length} checks ${failed === 1 ? "doesn't" : "don't"} pass.`,
        checks: checks.map((c, i) => ({ ...c, plain: plain[i]! })),
        exitTestUsd: usd,
      },
    };
  }
}

/** Buyable (listed) themes whose current basket includes the coin. */
export function themesHolding(s: Snapshot, coinId: string): { id: string; name: string }[] {
  return s.narratives.narratives
    .filter((n) => !n.duplicate_of && s.baskets[n.id]?.status === "ok" && s.baskets[n.id]!.tokens.some((t) => t.coinId === coinId))
    .map((n) => ({ id: n.id, name: n.name }));
}
