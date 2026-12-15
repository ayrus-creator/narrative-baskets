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
    /** Swap API V2 /build, used to build the user's buy transactions. */
    build: {
      url: "https://api.jup.ag/swap/v2/build",
      /** Keyless: 0.5 requests/s on a 60 s sliding window. */
      keylessRequestsPerMinute: 30,
      /** With JUPITER_API_KEY (free plan: 1 request/s). */
      keyedRequestsPerMinute: 60,
      maxConcurrency: 2,
    },
  },

  swap: {
    /** "Slippage max 1%". */
    slippageBps: 100,
    minAmountUsd: 1,
    maxAmountUsd: 1_000,
    solMint: "So11111111111111111111111111111111111111112",
    /** Compute-unit limit for simulation; the final limit is 1.2x the simulated use, capped here (Jupiter /build guide). */
    maxComputeUnits: 1_400_000,
    computeUnitMargin: 1.2,
    /** Rent-exempt minimum of a 165-byte token account, lamports. */
    tokenAccountRentLamports: 2_039_280,
    baseFeeLamportsPerSignature: 5_000,
    /** Rebuilds when Jupiter references a lookup table missing on-chain. */
    buildAttempts: 3,
    /**
     * `simpleRoutes`: Jupiter `maxAccounts` values to try, in order, until the swap fits in one legacy-size
     * transaction WITHOUT address lookup tables (1232 bytes). Fewer accounts means fewer hops, which can
     * cost price on thin coins (measured Dec 2026, $0.25 legs: GRIFFAIN and NOS the same, KLED -1.7%,
     * CLAUDIA -2.1%); the 1% slippage floor still applies.
     */
    simpleRouteMaxAccounts: [24, 20, 16],
    /**
     * Jupiter `maxAccounts` values to retry with when its best route fails simulation with
     * TooManyAccountLocks or doesn't fit in 1232 bytes (seen live Dec 2026: a 5-hop GRIFFAIN route).
     */
    fewerAccountsRetry: [40, 28],
    /**
     * Builds per client IP per minute. The app's per-coin mode (slow phones) builds each coin separately,
     * so a 6-coin basket takes 7 builds (preview + one per coin). Jupiter's own limiter still caps the total.
     */
    buildsPerIpPerMinute: 20,
  },
  solanaRpc: {
    /** Override with SOLANA_RPC_URL. Used only when CoinGecko's authority value is ambiguous. */
    url: "https://api.mainnet-beta.solana.com",
    /** Public mainnet RPC allows ~100 requests / 10s per IP; stay well under. */
    requestsPerMinute: 240,
    maxConcurrency: 4,
    maxRetries: 3,
  },
  /**
   * Devnet demo mode (POST /demo/*): play-money USDC and mock coins on devnet, priced from the real
   * mainnet selection and Jupiter quotes. Enabled when DEVNET_TREASURY_SECRET is set.
   */
  demo: {
    /** Override with DEVNET_RPC_URL. */
    rpcUrl: "https://api.devnet.solana.com",
    faucetUsdc: 10,
    /** Seeker perk: wallets holding a Seeker Genesis Token (mainnet) get this much instead. */
    seekerFaucetUsdc: 25,
    /** No faucet once the wallet holds this much demo USDC. */
    faucetMaxBalanceUsdc: 50,
    /** Faucet drips per wallet and per client IP, per hour. */
    // Generous: judges at one venue may share an IP address.
    faucetPerWalletPerHour: 6,
    faucetPerIpPerHour: 60,
    buildsPerIpPerMinute: 60,
    /** Below this the treasury can't pay rent and fees: the demo endpoints answer 503. */
    minTreasuryLamports: 50_000_000,
    /** Below this the server logs a refill warning. */
    warnTreasuryLamports: 500_000_000,
    /** How long to wait for a server-sent devnet transaction to confirm. */
    confirmTimeoutMs: 45_000,
    usdc: { symbol: "USDC", name: "USD Coin (demo)", decimals: 6 },
  },

  /** Solana USDC mint, as reported by CoinGecko /coins/usd-coin platforms.solana. */
  usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",

  cacheTtlSec: {
    default: 300,
    categories: 3_600,
    markets: 1_800,
    coinList: 86_400,
    /** Token info (authorities, honeypot) and top holders change slowly. */
    onchainInfo: 21_600,
    onchainHolders: 21_600,
    onchainPools: 3_600,
    marketChart: 3_600,
    globalChart: 1_800,
    jupiterQuote: 60,
    solPrice: 60,
    mintAccount: 21_600,
    accountOwner: 86_400,
    signatures: 86_400,
    transaction: 30 * 86_400,
    /** GET /search results, and the single-coin check (GET /coin/:id). */
    search: 600,
    /** GET /news per coin: headlines change through the day, not by the minute. */
    news: 1_800,
    coinLookup: 300,
    /** OHLCV candles: the 1-day chart moves fast, 7- and 30-day charts slowly. */
    chart1d: 300,
    chartLong: 3_600,
    /** Price charts of any coin (GET /chart/price/:id): 1D 5 min, 7D 15 min, longer ranges 1 h. */
    price1d: 300,
    price7d: 900,
    priceLong: 3_600,
    /** Last good search results, served when CoinGecko is rate-limiting us. */
    searchStale: 6 * 3_600,
  },

  /** Requests per client IP per minute for the public chart, search and coin-check endpoints. */
  publicLimits: { chartsPerMinute: 60, searchesPerMinute: 60, coinChecksPerMinute: 15, colorsPerMinute: 240 },

  universe: {
    marketsPerPage: 250,
    priceChangeWindows: "1h,24h,7d,30d",
    /**
     * A category needs at least this many Solana tokens (with a market cap above 0) to be scanned. 2: a theme
     * with even one or two safe coins shows as a Forming planet.
     */
    minSolanaTokens: 2,
    /**
     * Token-level exclusions: stablecoins, wrapped tokens, LSTs (fetched with pagination).
     * "bridged-tokens" is deliberately absent: CoinGecko puts real project tokens there (e.g. SPX6900,
     * bridged from Ethereum over Wormhole). Those go through the authority gate as BRIDGED (pass, 20% cap);
     * bridged duplicates are still caught by "wrapped-tokens" and the "Wrapped/Bridged" name rule.
     */
    exclusionCategories: ["stablecoins", "wrapped-tokens", "tokenized-gold", "liquid-staking-tokens", "liquid-staked-sol"],
    /** Heat is computed for these many top Solana tokens of a category (volume trend uses charts). */
    heatTopTokensForVolume: 5,
  },

  snapshot: {
    /** Full baskets (with Jupiter exit quotes) are rebuilt this often. */
    basketIntervalMin: 10,
    /**
     * Which themes are basketable is rediscovered this often: a scan of every non-blocklisted
     * category and its tokens, the main CoinGecko cost. 3 h keeps a 500k-call/month plan comfortable.
     */
    universeIntervalMin: 180,
  },

  narratives: {
    /**
     * Themes with at least this many (and fewer than weights.minTokens) passing tokens are "Forming" planets
     * (the API's `watchlist`): viewable, not buyable.
     */
    watchlistMinTokens: 1,
    /**
     * Two basketable themes are duplicates when their (pre-quote) baskets share at least this
     * much weight (sum over common tokens of the smaller weight). The theme with fewer Solana
     * tokens is kept; the other gets duplicate_of and is hidden from /narratives unless ?all=1.
     */
    duplicateMinSharedWeight: 0.5,
  },

  /**
   * Categories that are lists, not narratives. Reviewed by hand against the 785 CoinGecko
   * categories (2026-12-13). Each `pattern` is a regex matched against the category id; the
   * first match wins. `allow` overrides a pattern for ids that are real narratives.
   * Entries marked (extra) go beyond the original request; drop them to re-include.
   */
  categoryFilter: {
    allow: [
      { id: "x402-ecosystem", reason: "x402 payments: a protocol theme, not a chain" },
      { id: "virtuals-protocol-ecosystem", reason: "AI-agent tokens on Virtuals: a theme" },
      { id: "venice-ecosystem", reason: "AI protocol theme" },
      { id: "morpho-ecosystem", reason: "DeFi protocol theme" },
      { id: "curve-ecosystem", reason: "DeFi protocol theme" },
      { id: "ether-fi-ecosystem", reason: "DeFi protocol theme" },
      { id: "fluid-ecosystem", reason: "DeFi protocol theme" },
      { id: "venus-ecosystem", reason: "DeFi protocol theme" },
      { id: "reserve-ecosystem", reason: "DeFi protocol theme" },
      { id: "liquid-staking-governance-tokens", reason: "governance tokens of LST protocols (JTO, LDO), not LSTs" },
      { id: "liquid-restaking-governance-token", reason: "governance tokens of restaking protocols, not LRTs" },
    ],
    block: [
      // Exchange / launchpool / launchpad lists
      { pattern: "^binance-", reason: "exchange list (Binance launchpool/launchpad/alpha/HODLer/megadrop/peg)" },
      { pattern: "^(exchange-based-tokens|centralized-exchange-token-cex|coinbase-ecosystem|cefi)$", reason: "exchange tokens / exchange list" },
      { pattern: "launchpad|launchpool|-ido$|-tge$", reason: "launchpad / launchpool list" },
      { pattern: "^(pump-fun|pump-fun-creator|letsbonk-fun-ecosystem|believe-app-ecosystem|bagsapp-ecosystem|moonshot-ecosystem|clanker-ecosystem|four-meme-ecosystem|sun-pump-ecosystem|zora-creator-coins|creatorbid-ecosystem|flaunch-ecosystem|clawpump-ecosystem|printr-launchpad)$", reason: "launchpad venue list (where a token launched, not what it is)" },
      { pattern: "-fun-ecosystem$", reason: "launchpad venue list (*.fun)" },
      // VC / portfolio / picks
      { pattern: "-portfolio$", reason: "VC / fund portfolio" },
      { pattern: "^(murad-picks|yearn-yfi-partnerships-mergers)$", reason: "portfolio / picks list (extra)" },
      // "Made in X"
      { pattern: "^made-in-", reason: "country-of-origin list" },
      // Stablecoins, wrapped, bridged, LSTs
      { pattern: "stablecoin|^synthetic-dollar$", reason: "stablecoins" },
      { pattern: "^(wrapped-tokens|wormhole-assets|tokenized-btc)$|^bridged-", reason: "wrapped / bridged tokens" },
      { pattern: "^liquid-(re)?stak(ing|ed)", reason: "liquid staking / restaking tokens" },
      { pattern: "^(lp-tokens|yearn-vault-tokens|aave-tokens|compound-tokens|aarna-vault-tokens|midas-liquid-yield-tokens)$", reason: "receipt / vault tokens, wrappers of other assets (extra)" },
      { pattern: "^(securitize|bstocks|xstocks|superstate|tradable|robinhood-chain-stocks|backpack-securities|stonk|prestocks|metals-io|aktionariat|dinari|etherfuse|st0x|openstock|nest)-ecosystem$", reason: "tokenized-securities issuer list (extra)" },
      { pattern: "^(daomaker|bankr|baseline|ansem-io|orynth|topblastdotlol|pump-science|stx-city|nftstrategy|token-select)-ecosystem$", reason: "launchpad venue list (where a token launched, not what it is)" },
      // Chain ecosystems and single-platform ecosystems (anything not in `allow`)
      { pattern: "-ecosy?s?tem$", reason: "chain / platform ecosystem" },
      { pattern: "^(binance-smart-chain|shibarium|avalanche-subnet|superchain-ecosystem|base-native)$", reason: "chain ecosystem" },
      // Token standards and regulatory lists (extra)
      { pattern: "^(token-2022|spl22|brc-20|src-20|drc-20|asc-20|erc-404|dn-404|erc20i|runes|atomicals-arc-20|hybrid-token-standards)$", reason: "token standard list, not a theme (extra)" },
      { pattern: "^alleged-sec-securities$", reason: "regulatory list (extra)" },
    ],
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

  authority: {
    /** BRIDGED and MULTISIG tokens may hold at most this weight in a basket. */
    maxWeightBridged: 0.2,
    maxWeightMultisig: 0.2,
    /**
     * A MULTISIG token passes only if every other gate clears its threshold by this factor:
     * ">= min" gates need >= min * margin, "<= max" gates need <= max / margin
     * (volume, FDV/mcap, liquidity, wash ratio, pool age, top-10 holders, exit impact).
     */
    multisigMargin: 1.5,
    /** To match a vault PDA to a Squads multisig: signatures to list and transactions to read. */
    historySignatures: 20,
    historyTransactions: 6,
  },

  exitTest: {
    defaultBasketUsd: 100,
    maxPriceImpact: 0.01,
    stressMultiplier: 10,
  },

  weights: {
    /** An orbit needs this many safe coins: 3 is a "Small orbit", fullOrbitTokens or more a full one. */
    minTokens: 3,
    fullOrbitTokens: 4,
    maxTokens: 6,
    maxWeight: 0.3,
    /** A 3-coin orbit lets each coin go to 40% (3 x 30% would leave 10% in cash). Every other cap still applies. */
    smallOrbitMaxWeight: 0.4,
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
    /**
     * What a theme's 7d change is compared against:
     *  "global"           CoinGecko global market cap (BTC, ETH, stablecoins included)
     *  "solana-ecosystem" market-cap-weighted 7d change of the top 250 Solana-ecosystem coins
     *                     (stablecoins, wrapped tokens and LSTs excluded; SOL included)
     *  "sol"              SOL's 7d price change
     */
    benchmark: "solana-ecosystem" as "global" | "solana-ecosystem" | "sol",
    /** Relative strength (category − benchmark, percentage points) where its score reaches ~0.88 (tanh scale). */
    relStrength7dPct: 12,
    relStrength24hPct: 4,
    /** Volume trend (last 7d avg / prior avg) − 1 where its score reaches ~0.88. */
    volumeTrendScale: 0.4,
    oneCoinShare: 0.6,
    oneCoinPenalty: 0.75,
    componentWeights: { relStrength: 0.4, relStrength24h: 0.25, volumeTrend: 0.2, breadth: 0.15 },
    /**
     * Temperature bands (0-100). Labels: HOT (Rising) >= hot, WARM (Steady) >= warm, else COOLING (Fading). The app
     * draws a giant star from `giant`, a sun from `hot`, a shrinking star from `warm`, a cold planet below.
     */
    bands: { giant: 85, hot: 55, warm: 30 },
    /** HOT also needs at least this share of the category's Solana tokens up over 7d. */
    hotMinBreadth: 0.5,
  },

  /** Staying power (a text chip, see engine/stayingPower.ts). Volatility is annualized, of daily returns over 30d. */
  stayingPower: {
    giantFromMcapUsd: 5e9,
    giantBelowVol: 1.2,
    flashBelowMcapUsd: 3e8,
    flashFromVol: 1.8,
    /** A meme category this big still counts as a wave, not a flash. */
    memeGiantFromMcapUsd: 2e9,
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
