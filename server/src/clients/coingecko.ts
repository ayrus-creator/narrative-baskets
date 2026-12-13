import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { fetchJson } from "../lib/http.js";
import { RateLimiter } from "../lib/rateLimiter.js";
import type {
  CgCategory,
  CgCoinListEntry,
  CgGlobalMarketCapChart,
  CgMarket,
  CgMarketChart,
  MarketDataSource,
  OnchainPools,
  OnchainTokenInfo,
  OnchainTopHolders,
} from "./types.js";

export class CoinGeckoClient implements MarketDataSource {
  private readonly limiter = new RateLimiter(config.coingecko.requestsPerMinute, config.coingecko.maxConcurrency);
  /** Number of real HTTP requests made (cache misses). */
  requestCount = 0;

  constructor(
    private readonly apiKey: string,
    private readonly cache: TtlCache,
  ) {}

  private get<T>(path: string, params: Record<string, string | number | boolean>, ttlSec: number): Promise<T> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const pathAndQuery = qs ? `${path}?${qs}` : path;
    return this.cache.wrap(`cg:${pathAndQuery}`, ttlSec, () => {
      this.requestCount++;
      return fetchJson<T>(config.coingecko.baseUrl + pathAndQuery, {
        headers: { [config.coingecko.apiKeyHeader]: this.apiKey },
        limiter: this.limiter,
        maxRetries: config.coingecko.maxRetries,
      });
    });
  }

  categories() {
    return this.get<CgCategory[]>("/coins/categories", {}, config.cacheTtlSec.categories);
  }

  categoryMarkets(categoryId: string, page = 1) {
    return this.get<CgMarket[]>(
      "/coins/markets",
      {
        vs_currency: "usd",
        category: categoryId,
        per_page: config.universe.marketsPerPage,
        page,
        price_change_percentage: config.universe.priceChangeWindows,
      },
      config.cacheTtlSec.markets,
    );
  }

  coinList() {
    return this.get<CgCoinListEntry[]>("/coins/list", { include_platform: true }, config.cacheTtlSec.coinList);
  }

  marketChart(coinId: string, days: number) {
    return this.get<CgMarketChart>(
      `/coins/${encodeURIComponent(coinId)}/market_chart`,
      { vs_currency: "usd", days, interval: "daily" },
      config.cacheTtlSec.marketChart,
    );
  }

  globalMarketCapChart(days: number) {
    return this.get<CgGlobalMarketCapChart>(
      "/global/market_cap_chart",
      { vs_currency: "usd", days },
      config.cacheTtlSec.globalChart,
    );
  }

  tokenInfo(mint: string) {
    return this.get<OnchainTokenInfo>(`/onchain/networks/solana/tokens/${mint}/info`, {}, config.cacheTtlSec.onchainInfo);
  }

  tokenPools(mint: string) {
    return this.get<OnchainPools>(`/onchain/networks/solana/tokens/${mint}/pools`, {}, config.cacheTtlSec.onchainPools);
  }

  topHolders(mint: string, count: number) {
    return this.get<OnchainTopHolders>(
      `/onchain/networks/solana/tokens/${mint}/top_holders`,
      { holders: count },
      config.cacheTtlSec.onchainHolders,
    );
  }
}
