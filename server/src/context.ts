import { join } from "node:path";
import { CoinGeckoClient } from "./clients/coingecko.js";
import { JupiterClient } from "./clients/jupiter.js";
import { JupiterBuildClient } from "./clients/jupiterBuild.js";
import { SolanaRpcClient } from "./clients/solanaRpc.js";
import type { ChainSource, MarketDataSource, QuoteSource } from "./clients/types.js";
import { config } from "./config.js";
import { ChartService } from "./engine/charts.js";
import { CoinService } from "./engine/coinCheck.js";
import { PriceChartService } from "./engine/priceChart.js";
import { CoinColorService } from "./engine/coinColor.js";
import { DemoService, parseSecretKey } from "./demo/devnet.js";
import type { SwapDeps } from "./swap/build.js";
import { IdentityService, mainnetLookup } from "./identity/seeker.js";
import { NewsService } from "./engine/news.js";
import { TtlCache } from "./lib/cache.js";
import { getCoinGeckoApiKey } from "./lib/env.js";

export interface Deps {
  src: MarketDataSource;
  jup: QuoteSource;
  rpc: ChainSource;
  /** Building the user's buy transactions (POST /swap/*). */
  swap?: SwapDeps;
  /** Devnet demo mode (POST /demo/*); set when DEVNET_TREASURY_SECRET is. */
  demo?: DemoService;
  /** Seeker Genesis Token and .skr name of a wallet (mainnet reads). */
  identity?: IdentityService;
  /** Units of each display currency per 1 USD (CoinGecko /exchange_rates). */
  fxRates?: () => Promise<Record<string, number>>;
  /** Price charts from CoinGecko onchain OHLCV (GET /chart/*). */
  charts?: ChartService;
  /** Coin search and the single-coin safety check (GET /search, GET /coin/:id). */
  coins?: CoinService;
  /** Price charts of any CoinGecko coin by id (GET /chart/price/:id). */
  prices?: PriceChartService;
  /** A coin's own colour from its logo, to tint its chrome coin (GET /coin-color). */
  colors?: CoinColorService;
  /** Headlines about a theme's coins (GET /news/:categoryId). Supporting buzz; never part of heat. */
  news?: NewsService;
}

/** Real clients sharing one disk-backed cache in server/.cache. */
export function liveDeps(): Deps & { cg: CoinGeckoClient; rpc: SolanaRpcClient; swap: SwapDeps } {
  const cache = new TtlCache(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"));
  const cg = new CoinGeckoClient(getCoinGeckoApiKey(), cache);
  const rpc = new SolanaRpcClient(cache);
  const jup = new JupiterClient(cache);
  return {
    src: cg,
    jup,
    rpc,
    cg,
    swap: { jupiter: new JupiterBuildClient(), chain: rpc, prices: cg },
    identity: new IdentityService(mainnetLookup()),
    fxRates: () => cg.fxPerUsd(),
    charts: new ChartService(cg),
    coins: new CoinService(cg, cg, jup, rpc),
    prices: new PriceChartService(cg),
    colors: new CoinColorService(cache),
    news: new NewsService(cg),
  };
}

/**
 * The devnet demo (POST /demo/*) when DEVNET_TREASURY_SECRET is set: its own devnet RPC client
 * (DEVNET_RPC_URL, default the public devnet RPC); quotes and mainnet mint reads come from `deps`.
 */
export async function demoFromEnv(deps: Pick<Deps, "jup" | "rpc">, env: NodeJS.ProcessEnv = process.env): Promise<DemoService | undefined> {
  const secret = env.DEVNET_TREASURY_SECRET;
  if (!secret) return undefined;
  // Memory-only cache: devnet reads (balances, statuses) are never cached anyway.
  const devnet = new SolanaRpcClient(new TtlCache(null), env.DEVNET_RPC_URL || config.demo.rpcUrl);
  return DemoService.create(parseSecretKey(secret), devnet, deps.jup, deps.rpc);
}
