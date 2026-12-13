import { join } from "node:path";
import { CoinGeckoClient } from "./clients/coingecko.js";
import { JupiterClient } from "./clients/jupiter.js";
import { SolanaRpcClient } from "./clients/solanaRpc.js";
import type { ChainSource, MarketDataSource, QuoteSource } from "./clients/types.js";
import { TtlCache } from "./lib/cache.js";
import { getCoinGeckoApiKey } from "./lib/env.js";

export interface Deps {
  src: MarketDataSource;
  jup: QuoteSource;
  rpc: ChainSource;
}

/** Real clients sharing one disk-backed cache in server/.cache. */
export function liveDeps(): Deps & { cg: CoinGeckoClient; rpc: SolanaRpcClient } {
  const cache = new TtlCache(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"));
  const cg = new CoinGeckoClient(getCoinGeckoApiKey(), cache);
  return { src: cg, jup: new JupiterClient(cache), rpc: new SolanaRpcClient(cache), cg };
}
