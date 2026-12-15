/** Response shapes confirmed against the CoinGecko Pro OpenAPI spec (coingecko-docs MCP). */

/** GET /coins/categories */
export interface CgCategory {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
  content: string | null;
  top_3_coins_id: string[];
  top_3_coins: string[];
  volume_24h: number | null;
  updated_at: string;
}

/** GET /coins/list?include_platform=true */
export interface CgCoinListEntry {
  id: string;
  symbol: string;
  name: string;
  platforms: Record<string, string | null>;
}

/** GET /coins/markets (with price_change_percentage=1h,24h,7d,30d) */
export interface CgMarket {
  id: string;
  symbol: string;
  name: string;
  current_price: number | null;
  market_cap: number | null;
  market_cap_rank: number | null;
  fully_diluted_valuation: number | null;
  total_volume: number | null;
  price_change_percentage_24h: number | null;
  circulating_supply: number | null;
  total_supply: number | null;
  max_supply: number | null;
  last_updated: string | null;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  price_change_percentage_30d_in_currency?: number | null;
  /** Logo URL. */
  image?: string | null;
}

/** GET /coins/{id}/market_chart — [unix ms, value] pairs. */
export interface CgMarketChart {
  prices: [number, number][];
  market_caps: [number, number][];
  total_volumes: [number, number][];
}

/** GET /global/market_cap_chart */
export interface CgGlobalMarketCapChart {
  market_cap_chart: {
    market_cap: [number, number][];
    volume: [number, number][];
  };
}

/** GET /onchain/networks/solana/tokens/{address}/info */
export interface OnchainTokenInfo {
  data: {
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      symbol: string;
      decimals: number | null;
      coingecko_coin_id: string | null;
      gt_score: number | null;
      holders: {
        count: number | null;
        distribution_percentage: {
          top_10: string | null;
          "11_20": string | null;
          "21_40": string | null;
          rest: string | null;
        } | null;
        last_updated: string | null;
      } | null;
      /** "no" = revoked, "yes" = active, null = not reported (ambiguous; verified over RPC). */
      mint_authority: string | null;
      freeze_authority: string | null;
      is_honeypot: string | boolean | null;
    };
  };
}

/** GET /onchain/networks/solana/tokens/{address}/pools */
export interface OnchainPool {
  id: string;
  type: "pool";
  attributes: {
    address: string;
    name: string;
    pool_created_at: string | null;
    base_token_price_usd: string | null;
    fdv_usd: string | null;
    market_cap_usd: string | null;
    volume_usd: { h24?: string | null; h6?: string | null; h1?: string | null };
    reserve_in_usd: string | null;
  };
  relationships?: {
    base_token?: { data: { id: string } };
    quote_token?: { data: { id: string } };
    dex?: { data: { id: string } };
  };
}
export interface OnchainPools {
  data: OnchainPool[];
}

/** GET /onchain/networks/solana/tokens/{address}/top_holders */
export interface OnchainTopHolder {
  rank: number;
  address: string;
  label: string | null;
  amount: string;
  /** Percent of total supply, e.g. "31.0041". */
  percentage: string;
  value: string;
}
export interface OnchainTopHolders {
  data: {
    id: string;
    type: string;
    attributes: { last_updated_at: string; holders: OnchainTopHolder[] };
  };
}

/** GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}: [unix s, open, high, low, close, volume USD], newest first. */
export interface OnchainOhlcv {
  data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } };
}

/** GET /search?query= (coins only; exchanges, categories and NFTs are ignored). */
export interface CgSearch {
  coins: Array<{ id: string; name: string; symbol: string; market_cap_rank: number | null; thumb: string | null; large: string | null }>;
}

/** Price charts (GET /chart/*): CoinGecko onchain OHLCV of a token's pools. */
export interface ChartSource {
  tokenPools(mint: string): Promise<OnchainPools>;
  /** `token`: the mint to chart (the pool's base or quote side). */
  poolOhlcv(pool: string, timeframe: "day" | "hour" | "minute", aggregate: number, limit: number, token: string, ttlSec: number): Promise<OnchainOhlcv>;
}

/** Coin search and lookup (GET /search, GET /coin/:id). */
export interface CoinLookupSource {
  search(query: string): Promise<CgSearch>;
  /** /coins/markets for these ids, up to 250 (with 24h, 7d and 30d change). */
  marketsByIds(ids: string[]): Promise<CgMarket[]>;
}

/** GET /coins/{id}/ohlc: [close time ms, open, high, low, close] rows, oldest first. */
export type CgOhlc = [number, number, number, number, number][];

/** Price charts of any CoinGecko coin by id (GET /chart/price/:id). */
export interface PriceChartSource {
  /** /coins/{id}/ohlc; `interval` "daily" (paid plans) for 30 / 90 days, otherwise CoinGecko's own candle size. */
  coinOhlc(id: string, days: number, interval: "daily" | undefined, ttlSec: number): Promise<CgOhlc>;
  /** /coins/{id}/market_chart at CoinGecko's own granularity (5 min for 1 day, hourly to 90 days, then daily). */
  coinPrices(id: string, days: number, ttlSec: number): Promise<CgMarketChart>;
}

/** Jupiter GET /swap/v1/quote (priceImpactPct is a fraction: "0.01" = 1%). */
export interface JupiterQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: Array<{ swapInfo: { ammKey: string; label: string }; percent: number | null }>;
}

/** Everything the engine reads from the outside world. Tests implement this with fixtures. */
export interface MarketDataSource {
  categories(): Promise<CgCategory[]>;
  /** One page of markets for a category (per_page 250). */
  categoryMarkets(categoryId: string, page?: number): Promise<CgMarket[]>;
  coinList(): Promise<CgCoinListEntry[]>;
  marketChart(coinId: string, days: number): Promise<CgMarketChart>;
  globalMarketCapChart(days: number): Promise<CgGlobalMarketCapChart>;
  tokenInfo(mint: string): Promise<OnchainTokenInfo>;
  tokenPools(mint: string): Promise<OnchainPools>;
  topHolders(mint: string, count: number): Promise<OnchainTopHolders>;
}

/** Mint authorities read from the chain (null = revoked). */
export interface MintAuthorities {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  /** Owning program, e.g. "spl-token" or "spl-token-2022". */
  program: string;
  decimals?: number;
}

export interface MintAccountSource {
  /** Parsed mint account, or null if the account is missing / not a mint. Throws on transport errors. */
  mintAuthorities(mint: string): Promise<MintAuthorities | null>;
}

export interface AccountSummary {
  /** Owning program. */
  owner: string;
  executable: boolean;
  space: number;
}

/** Chain reads used to classify who holds a mint / freeze authority. */
export interface ChainSource extends MintAccountSource {
  /** Owner of each account, or null where the account does not exist. Same order as the input. */
  accounts(addresses: string[]): Promise<(AccountSummary | null)[]>;
  /** Raw account data (null if the account does not exist). */
  accountData(address: string): Promise<{ owner: string; data: Uint8Array } | null>;
  /** Recent successful transaction signatures that touch `address`, newest first. */
  signatures(address: string, limit: number): Promise<string[]>;
  /** Every account key of a transaction (including lookup-table addresses), or null if not found. */
  transactionAccountKeys(signature: string): Promise<string[] | null>;
}

export interface QuoteSource {
  /** Quote selling `amountRaw` base units of `inputMint` for `outputMint`. */
  quote(inputMint: string, outputMint: string, amountRaw: bigint): Promise<JupiterQuote>;
}

/** One instruction as Jupiter's /swap/v2/build returns it. */
export interface JupiterInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  /** base64 */
  data: string;
}

/** Response of GET https://api.jup.ag/swap/v2/build (fields this server uses). */
export interface JupiterBuild {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct?: string;
  routePlan: Array<{ swapInfo: { ammKey: string; label: string }; percent: number | null }>;
  computeBudgetInstructions: JupiterInstruction[];
  setupInstructions: JupiterInstruction[];
  swapInstruction: JupiterInstruction;
  cleanupInstruction: JupiterInstruction | null;
  otherInstructions: JupiterInstruction[];
  tipInstruction: JupiterInstruction | null;
  /** Lookup-table address -> the addresses it holds. */
  addressesByLookupTableAddress: Record<string, string[]>;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
  transactionVersion: number;
}

export interface SwapBuildParams {
  inputMint: string;
  outputMint: string;
  amountRaw: bigint;
  taker: string;
  slippageBps: number;
  /** DEX labels to route around (Jupiter's `excludeDexes`, case-sensitive). */
  excludeDexes?: string[];
  /** Jupiter's `maxAccounts` (1-64, default 64): caps the accounts the route may use. */
  maxAccounts?: number;
}

export interface SwapBuildSource {
  build(p: SwapBuildParams): Promise<JupiterBuild>;
}

export interface SimulationResult {
  err: unknown;
  unitsConsumed: number | null;
  logs: string[];
}

export interface SignatureStatus {
  signature: string;
  /** null: not found (yet). */
  confirmationStatus: "processed" | "confirmed" | "finalized" | null;
  err: unknown;
}

/** Uncached chain reads for building and tracking a user's swaps. */
export interface WalletChain {
  /** Simulate an unsigned transaction (sigVerify off, blockhash replaced). */
  simulate(txBase64: string): Promise<SimulationResult>;
  /** SOL (lamports) and the balance of `mint` (raw units) held by `owner`. */
  balances(owner: string, mint: string): Promise<{ lamports: bigint; tokenRaw: bigint }>;
  /** Whether each account exists, same order. */
  exists(addresses: string[]): Promise<boolean[]>;
  signatureStatuses(signatures: string[]): Promise<SignatureStatus[]>;
  /** The latest blockhash at "confirmed" commitment and the last block height it is valid for. */
  latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
}

export interface PriceSource {
  /** USD price of SOL. */
  solPriceUsd(): Promise<number>;
}
