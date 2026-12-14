import { join } from "node:path";
import { CoinGeckoClient } from "./clients/coingecko.js";
import { JupiterClient } from "./clients/jupiter.js";
import { JupiterBuildClient } from "./clients/jupiterBuild.js";
import { SolanaRpcClient } from "./clients/solanaRpc.js";
import type { ChainSource, MarketDataSource, QuoteSource } from "./clients/types.js";
import { config } from "./config.js";
import { DemoService, parseSecretKey } from "./demo/devnet.js";
import type { SwapDeps } from "./swap/build.js";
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
}

/** Real clients sharing one disk-backed cache in server/.cache. */
export function liveDeps(): Deps & { cg: CoinGeckoClient; rpc: SolanaRpcClient; swap: SwapDeps } {
  const cache = new TtlCache(process.env.NARRATIVE_BASKETS_CACHE_DIR ?? join(import.meta.dirname, "..", ".cache"));
  const cg = new CoinGeckoClient(getCoinGeckoApiKey(), cache);
  const rpc = new SolanaRpcClient(cache);
  return { src: cg, jup: new JupiterClient(cache), rpc, cg, swap: { jupiter: new JupiterBuildClient(), chain: rpc, prices: cg } };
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
