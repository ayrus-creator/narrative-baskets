import { config } from "../config.js";
import type { ChainSource, CoinLookupSource, MarketDataSource, QuoteSource } from "../clients/types.js";
import { TtlCache } from "../lib/cache.js";
import type { Snapshot } from "../snapshot.js";
import { AuthorityInspector } from "./authority.js";
import { exitCheck, maxImpactFor } from "./basket.js";
import { plainReasons } from "./explain.js";
import { exitTest } from "./exitTest.js";
import { type CheckResult, runSafety } from "./safety.js";
import { buildSolanaMintMap, loadExclusionIds } from "./universe.js";

const MAX_RESULTS = 15;
const pctFraction = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : v / 100);

export interface SearchHit {
  id: string;
  name: string;
  symbol: string;
  thumb: string | null;
  marketCapRank: number | null;
  priceUsd: number | null;
  change24h: number | null;
  /** Solana mint, or null when the coin has no Solana address (shown greyed: "not on Solana"). */
  mint: string | null;
  onSolana: boolean;
}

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

/**
 * "Check any coin": CoinGecko search, and the basket engine's safety gates plus a $100 exit quote run on one coin.
 * Results are cached for 10 min (search) and 5 min (coin checks).
 */
export class CoinService {
  private readonly cache = new TtlCache(null);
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

  private async mints(): Promise<Map<string, string>> {
    return buildSolanaMintMap(await this.src.coinList());
  }

  search(query: string): Promise<SearchHit[]> {
    const q = query.trim().toLowerCase();
    return this.cache.wrap(`search:${q}`, config.cacheTtlSec.search, async () => {
      const [res, mints] = await Promise.all([this.lookup.search(q), this.mints()]);
      const coins = (res.coins ?? []).slice(0, MAX_RESULTS);
      if (coins.length === 0) return [];
      const markets = await this.lookup.marketsByIds(coins.map((c) => c.id)).catch(() => []);
      const byId = new Map(markets.map((m) => [m.id, m]));
      return coins.map((c) => {
        const m = byId.get(c.id);
        const mint = mints.get(c.id) ?? null;
        return {
          id: c.id,
          name: c.name,
          symbol: c.symbol.toUpperCase(),
          thumb: c.thumb ?? m?.image ?? null,
          marketCapRank: c.market_cap_rank ?? null,
          priceUsd: m?.current_price ?? null,
          change24h: pctFraction(m?.price_change_percentage_24h_in_currency ?? m?.price_change_percentage_24h),
          mint,
          onSolana: mint != null,
        };
      });
    });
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
    if (!mint) return { ...base, message: "This coin isn't on Solana, so it can't be a moon in an orbit." };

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
