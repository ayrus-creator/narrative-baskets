/**
 * Every tunable number in the engine lives here.
 * Percentages are written as fractions (0.01 = 1%) unless the name says `Pct`.
 */
export const config = {
  coingecko: {
    baseUrl: "https://pro-api.coingecko.com/api/v3",
    apiKeyHeader: "x-cg-pro-api-key",
    /** Stay under the plan limit (Analyst = 500/min, reported by GET /key). */
    requestsPerMinute: 400,
    maxConcurrency: 8,
    maxRetries: 4,
  },
  jupiter: {
    quoteUrl: "https://lite-api.jup.ag/swap/v1/quote",
    /** Keyless lite tier is ~1 req/s; stay a little under it. */
    requestsPerMinute: 50,
    maxConcurrency: 1,
    maxRetries: 4,
    slippageBps: 50,
  },
  solanaRpc: {
    /** Override with SOLANA_RPC_URL. Used only when CoinGecko's authority value is ambiguous. */
    url: "https://api.mainnet-beta.solana.com",
    /** Public mainnet RPC allows ~100 requests / 10s per IP; stay well under. */
    requestsPerMinute: 240,
    maxConcurrency: 4,
    maxRetries: 3,
  },
  /** Solana USDC mint, as reported by CoinGecko /coins/usd-coin platforms.solana. */
  usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",

  cacheTtlSec: {
    default: 300,
    categories: 600,
    markets: 600,
    coinList: 86_400,
    onchain: 600,
    marketChart: 600,
    globalChart: 600,
    jupiterQuote: 60,
    mintAccount: 3_600,
  },

  universe: {
    marketsPerPage: 250,
    priceChangeWindows: "1h,24h,7d,30d",
    /** A category needs at least this many Solana tokens (with a market cap above 0) to be eligible. */
    minSolanaTokens: 4,
    /** Categories used to exclude stablecoins and wrapped tokens (fetched with pagination). */
    exclusionCategories: ["stablecoins", "wrapped-tokens", "bridged-tokens", "tokenized-gold"],
    /** Heat is computed for these many top Solana tokens of a category (volume trend uses charts). */
    heatTopTokensForVolume: 5,
  },

  safety: {
    /** Only the top-N Solana tokens by market cap get onchain checks (saves API calls). */
    maxCandidatesForOnchainChecks: 40,
    minBestPoolLiquidityUsd: 250_000,
    min24hVolumeUsd: 100_000,
    /** DEX 24h volume divided by DEX liquidity above this suggests wash trading. */
    maxVolumeToLiquidity: 20,
    minPoolAgeDays: 30,
    /** A pool is "major" if its liquidity is at least this fraction of the best pool... */
    majorPoolMinShareOfBest: 0.1,
    /** ...and at least this many USD. */
    majorPoolMinLiquidityUsd: 50_000,
    /** Fail if the top-10 non-pool, non-exchange, non-burn holders own this share or more. */
    maxTop10HolderShare: 0.5,
    /** How many holders to fetch so ten remain after exclusions. */
    holdersToFetch: 40,
    maxFdvToMarketCap: 3,
    /** Treat a token as a stablecoin if its price is within this band of $1 and its name/symbol says USD. */
    stablePriceBand: 0.03,
  },

  exitTest: {
    defaultBasketUsd: 100,
    maxPriceImpact: 0.01,
    stressMultiplier: 10,
  },

  weights: {
    minTokens: 4,
    maxTokens: 6,
    maxWeight: 0.3,
    /** A position may be at most this share of the token's best-pool liquidity. */
    maxShareOfPoolLiquidity: 0.005,
    historyDays: 30,
    /** Volatility floor so a near-flat series can't absorb all the weight. */
    minAnnualVol: 0.05,
    quality: {
      weights: { liquidity: 0.35, age: 0.2, holders: 0.25, volatility: 0.2 },
      /** log10 USD liquidity mapped linearly from these bounds to 0..1. */
      liquidityLog10Range: [Math.log10(250_000), 7] as [number, number],
      /** Age in days that scores 1.0. */
      fullScoreAgeDays: 365,
      /** Annualized vol mapped from these bounds to a score of 1..0. */
      volRange: [0.5, 3] as [number, number],
    },
  },

  heat: {
    /** Relative strength (category 7d − market 7d, in percentage points) that maps to a full score. */
    fullScoreRelStrengthPct: 15,
    /** Volume trend ratio (last 7d avg / prior 23d avg) that maps to a full score. */
    fullScoreVolumeTrend: 1.5,
    oneCoinShare: 0.6,
    oneCoinPenalty: 0.75,
    componentWeights: { relStrength: 0.45, breadth: 0.3, volumeTrend: 0.25 },
    hotMinScore: 0.6,
    warmMinScore: 0.4,
    /** HOT also needs at least this share of the category's Solana tokens up over 7d. */
    hotMinBreadth: 0.5,
  },

  riskometer: {
    /** Annualized basket volatility upper bounds for LOW, MODERATE, HIGH; above is VERY_HIGH. */
    volBands: [0.6, 0.9, 1.3] as [number, number, number],
    /** Weighted average best-pool liquidity below this bumps the level up one notch. */
    thinLiquidityUsd: 1_000_000,
    /** Weighted stress-quote price impact above this bumps the level up one notch. */
    stressImpactBump: 0.02,
  },
} as const;

export type Config = typeof config;
