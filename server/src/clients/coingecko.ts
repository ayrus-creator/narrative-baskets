import type { CgNewsItem } from "../engine/news.js";
import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { fetchJson } from "../lib/http.js";
import { RateLimiter } from "../lib/rateLimiter.js";
import type {
  CgCategory,
  CgCoinListEntry,
  CgSearch,
  ChartSource,
  CoinLookupSource,
  OnchainOhlcv,
  CgGlobalMarketCapChart,
  CgMarket,
  CgMarketChart,
  CgOhlc,
  MarketDataSource,
  PriceChartSource,
  PriceSource,
  OnchainPools,
  OnchainTokenInfo,
  OnchainTopHolders,
} from "./types.js";

export class CoinGeckoClient implements MarketDataSource, PriceSource, ChartSource, CoinLookupSource, PriceChartSource {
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

  /** The latest news (not guides) mentioning a coin (GET /news, paid plans). */
  coinNews(coinId: string) {
    return this.get<CgNewsItem[]>("/news", { coin_id: coinId, type: "news", per_page: 20 }, config.cacheTtlSec.news);
  }

  async solPriceUsd(): Promise<number> {
    const r = await this.get<{ solana?: { usd?: number } }>("/simple/price", { ids: "solana", vs_currencies: "usd" }, config.cacheTtlSec.solPrice);
    const p = r.solana?.usd;
    if (!p || !(p > 0)) throw new Error("CoinGecko returned no SOL price");
    return p;
  }

  /**
   * GET /exchange_rates (BTC-based) turned into units per 1 USD for the app's display currencies:
   * { usd: 1, inr: 84.1, eur: 0.95 }.
   */
  async fxPerUsd(currencies: readonly string[] = ["usd", "inr", "eur"]): Promise<Record<string, number>> {
    const r = await this.get<{ rates?: Record<string, { value?: number }> }>("/exchange_rates", {}, 3600);
    const usd = r.rates?.usd?.value;
    if (!usd || !(usd > 0)) throw new Error("CoinGecko returned no USD exchange rate");
    const out: Record<string, number> = {};
    for (const c of currencies) {
      const v = r.rates?.[c]?.value;
      if (v && v > 0) out[c] = c === "usd" ? 1 : v / usd;
    }
    return out;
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

  poolOhlcv(pool: string, timeframe: "day" | "hour" | "minute", aggregate: number, limit: number, token: string, ttlSec: number) {
    return this.get<OnchainOhlcv>(
      `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/${timeframe}`,
      { aggregate, limit, currency: "usd", token },
      ttlSec,
    );
  }

  search(query: string) {
    return this.get<CgSearch>("/search", { query }, config.cacheTtlSec.search);
  }

  marketsByIds(ids: string[]) {
    return this.get<CgMarket[]>(
      "/coins/markets",
      { vs_currency: "usd", ids: ids.join(","), per_page: 250, price_change_percentage: config.universe.priceChangeWindows },
      config.cacheTtlSec.coinLookup,
    );
  }

  coinOhlc(id: string, days: number, interval: "daily" | undefined, ttlSec: number) {
    return this.get<CgOhlc>(
      `/coins/${encodeURIComponent(id)}/ohlc`,
      { vs_currency: "usd", days, ...(interval ? { interval } : {}) },
      ttlSec,
    );
  }

  coinPrices(id: string, days: number, ttlSec: number) {
    return this.get<CgMarketChart>(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: "usd", days }, ttlSec);
  }
}
