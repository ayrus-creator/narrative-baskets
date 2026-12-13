import { config } from "../config.js";
import type { CgCategory, CgCoinListEntry, CgMarket, MarketDataSource } from "../clients/types.js";

export interface SolanaToken {
  coinId: string;
  mint: string;
  market: CgMarket;
}

export interface CategoryUniverse {
  category: CgCategory;
  /** Every coin on the first markets page (used for category-wide stats). */
  markets: CgMarket[];
  solanaTokens: SolanaToken[];
  eligible: boolean;
}

/** coin id -> Solana mint, for coins that have a non-empty Solana platform address. */
export function buildSolanaMintMap(list: CgCoinListEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const coin of list) {
    const mint = coin.platforms?.solana?.trim();
    if (mint) map.set(coin.id, mint);
  }
  return map;
}

export function solanaTokensOf(markets: CgMarket[], mints: Map<string, string>): SolanaToken[] {
  const seen = new Set<string>();
  const out: SolanaToken[] = [];
  for (const market of markets) {
    const mint = mints.get(market.id);
    if (!mint || seen.has(mint)) continue;
    seen.add(mint);
    out.push({ coinId: market.id, mint, market });
  }
  return out;
}

export function buildCategoryUniverse(
  category: CgCategory,
  markets: CgMarket[],
  mints: Map<string, string>,
  minSolanaTokens: number = config.universe.minSolanaTokens,
): CategoryUniverse {
  const solanaTokens = solanaTokensOf(markets, mints);
  const measurable = solanaTokens.filter((t) => (t.market.market_cap ?? 0) > 0).length;
  return { category, markets, solanaTokens, eligible: measurable >= minSolanaTokens };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface UniverseOptions {
  /** Called after each category is fetched (for CLI progress). */
  onProgress?: (done: number, total: number) => void;
  /** Categories whose markets are not fetched (returned with no tokens, not eligible). */
  skip?: (categoryId: string) => boolean;
}

/** Fetch every category and its markets, and tag which are eligible Solana narratives. */
export async function loadUniverse(src: MarketDataSource, opts: UniverseOptions = {}): Promise<CategoryUniverse[]> {
  const [categories, list] = await Promise.all([src.categories(), src.coinList()]);
  const mints = buildSolanaMintMap(list);
  let done = 0;
  return mapLimit(categories, config.coingecko.maxConcurrency, async (category) => {
    let markets: CgMarket[] = [];
    if (!opts.skip?.(category.id)) {
      try {
        markets = await src.categoryMarkets(category.id);
      } catch {
        markets = [];
      }
    }
    opts.onProgress?.(++done, categories.length);
    return buildCategoryUniverse(category, markets, mints);
  });
}

/** Load a single category without scanning the whole universe. */
export async function loadCategory(src: MarketDataSource, categoryId: string): Promise<CategoryUniverse> {
  const [categories, list] = await Promise.all([src.categories(), src.coinList()]);
  const category = categories.find((c) => c.id === categoryId);
  if (!category) throw new UnknownCategoryError(categoryId);
  const markets = await src.categoryMarkets(categoryId);
  return buildCategoryUniverse(category, markets, buildSolanaMintMap(list));
}

/** Coin ids in the stablecoin / wrapped exclusion categories (all pages). */
export async function loadExclusionIds(src: MarketDataSource): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const cat of config.universe.exclusionCategories) {
    for (let page = 1; page <= 10; page++) {
      let rows: CgMarket[];
      try {
        rows = await src.categoryMarkets(cat, page);
      } catch {
        break;
      }
      rows.forEach((r) => ids.add(r.id));
      if (rows.length < config.universe.marketsPerPage) break;
    }
  }
  return ids;
}

export class UnknownCategoryError extends Error {
  constructor(readonly categoryId: string) {
    super(`Unknown category: ${categoryId}`);
  }
}
