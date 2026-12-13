import { join } from "node:path";
import { CoinGeckoClient } from "./clients/coingecko.js";
import { JupiterClient } from "./clients/jupiter.js";
import { JupiterBuildClient } from "./clients/jupiterBuild.js";
import { SolanaRpcClient } from "./clients/solanaRpc.js";
import type { ChainSource, MarketDataSource, QuoteSource } from "./clients/types.js";
import type { SwapDeps } from "./swap/build.js";
import { TtlCache } from "./lib/cache.js";
import { getCoinGeckoApiKey } from "./lib/env.js";

export interface Deps {
  src: MarketDataSource;
  jup: QuoteSource;
  rpc: ChainSource;
  /** Building the user's buy transactions (POST /swap/*). */
  swap?: SwapDeps;
}

/** Real clients sharing one disk-backed cache in server/.cache. */
export function liveDeps(): Deps & { cg: CoinGeckoClient; rpc: SolanaRpcClient; swap: SwapDeps } {
  const cache = new TtlCache(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"));
  const cg = new CoinGeckoClient(getCoinGeckoApiKey(), cache);
  const rpc = new SolanaRpcClient(cache);
  return { src: cg, jup: new JupiterClient(cache), rpc, cg, swap: { jupiter: new JupiterBuildClient(), chain: rpc, prices: cg } };
}
