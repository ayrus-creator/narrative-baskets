import { join } from "node:path";
import { CoinGeckoClient } from "./clients/coingecko.js";
import { JupiterClient } from "./clients/jupiter.js";
import type { MarketDataSource, QuoteSource } from "./clients/types.js";
import { TtlCache } from "./lib/cache.js";
import { getCoinGeckoApiKey } from "./lib/env.js";

export interface Deps {
  src: MarketDataSource;
  jup: QuoteSource;
}

/** Real clients sharing one disk-backed cache in server/.cache. */
export function liveDeps(): Deps & { cg: CoinGeckoClient } {
  const cache = new TtlCache(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"));
  const cg = new CoinGeckoClient(getCoinGeckoApiKey(), cache);
  return { src: cg, jup: new JupiterClient(cache), cg };
}
