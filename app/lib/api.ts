import { AppConfig } from '@/constants/app-config'
import type { Candle } from '@/lib/chart-math'

/** Mints the server accepts as input for a buy. */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const SOL_MINT = 'So11111111111111111111111111111111111111112'

export type HeatLabel = 'HOT' | 'WARM' | 'COOLING'
export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH'

export interface FailureReason {
  check: string
  name: string
  count: number
  /** "12 coins trade too little each day." */
  plain: string
}

/** The API's HOT / WARM / COOLING, shown as Rising / Steady / Fading (lib/format.ts trendWord). */
export interface Heat {
  /** A band of `temperature`: HOT (Rising) 55+, WARM (Steady) 30-55, COOLING (Fading) under 30. */
  label: HeatLabel
  score: number
  /** One heat scale, 0-100 (vs the Solana ecosystem over 7d and 24h, plus volume trend). Drives the body. */
  temperature?: number
  /** The theme's 7-day change minus Solana's, as a fraction. */
  relativeStrength?: number
}

export interface Spark {
  v: number[]
  change: number | null
}

export interface StayingPower {
  kind: 'giant' | 'wave' | 'flash'
  /** "Big theme · usually months" / "Mid wave · usually weeks" / "Fast hype · often days" */
  label: string
}

export interface Narrative {
  id: string
  name: string
  flag: 'basketable' | 'no_safe_basket' | 'hot_no_safe_basket' | 'watchlist'
  solanaTokenCount: number
  /** The category's market cap (USD), for "Biggest theme". */
  categoryMarketCapUsd?: number | null
  heat: Heat
  gates: { passed: number; failed: number; topFailureReasons: FailureReason[] }
  basket?: { tokens: { coinId: string; symbol: string; image?: string | null; weight: number }[] } | null
  riskometer?: { level: RiskLevel; basketVolatility: number } | null
  basketExitCost?: number | null
  duplicate_of?: string
  /** How long its runs usually last: a chip, not a promise. */
  staying?: StayingPower
  /** The 7-day sparkline, precomputed by the server: values scaled 0..1, and the change. */
  spark?: Spark
  /** A buyable 3-coin orbit ("Small orbit"): the same checks and caps, at most 40% per coin. */
  small?: boolean
  reason?: string
  /** Forming planets (the API's watchlist, 1–2 safe coins): their safe coins, and how many an orbit needs. */
  passingTokens?: string[]
  needed?: number
}

export interface NarrativesResponse {
  updatedAt: string
  universeUpdatedAt: string
  basketUsd: number
  narratives: Narrative[]
  watchlist: Narrative[]
}

export interface CheckResult {
  id: string
  name: string
  status: 'pass' | 'fail' | 'skipped'
  value?: string
  reason?: string
}

export interface QuoteOutcome {
  usdIn: number
  usdOut: number | null
  priceImpact: number | null
  exitCost: number | null
  route: string[]
  error?: string
}

export interface BasketToken {
  coinId: string
  symbol: string
  name: string
  mint: string
  /** CoinGecko logo URL. */
  image?: string | null
  weight: number
  authority: { label: 'revoked' | 'bridged' | 'multisig'; via?: string; maxWeight?: number }
  checks: CheckResult[]
  /** One plain-English sentence per check. */
  plain: string[]
  exit: { passed: boolean; reason?: string; quote: QuoteOutcome }
}

export interface RejectedToken {
  coinId: string
  symbol: string
  name: string
  image?: string | null
  stage: 'safety' | 'history' | 'exit' | 'not_selected'
  reasons: string[]
  checks: CheckResult[]
  plain: string[]
}

export interface Basket {
  updatedAt: string
  category: { id: string; name: string }
  status: 'ok' | 'insufficient' | 'ineligible'
  message?: string
  basketUsd: number
  tokens: BasketToken[]
  rejected: RejectedToken[]
  exitCost: { basketExitCost: number; weightedPriceImpact: number } | null
  riskometer: { level: RiskLevel; basketVolatility: number; reasons: string[] } | null
  heat: Heat
  staying?: StayingPower
}

export interface SwapLeg {
  coinId: string
  symbol: string
  mint: string
  weight: number
  usdIn: number
  inAmount: number
  expectedOut: number | null
  minimumOut: number | null
  priceImpact: number | null
  route: string[]
  status: 'ready' | 'failed'
  error?: string
  transaction?: string
  createsTokenAccount?: boolean
}

export interface SwapBuild {
  categoryId: string
  builtAt: string
  /** Block height after which the transactions can no longer land (one fresh blockhash for all). */
  lastValidBlockHeight?: number | null
  userPublicKey: string
  input: { asset: 'USDC' | 'SOL'; mint: string; amountUsd: number; amount: number; priceUsd: number }
  slippageBps: number
  legs: SwapLeg[]
  /** Unsigned base64 transactions of the ready legs, in leg order. */
  transactions: string[]
  totals: {
    readyLegs: number
    failedLegs: number
    usdIn: number
    networkFeeSol: number
    accountRentSol: number
    solNeeded: number
  }
  balances: { sol: number; input: number }
  warnings: string[]
}

export interface SwapStatus {
  signature: string
  state: 'confirmed' | 'pending' | 'failed' | 'not_found'
  err: unknown
}

// --- Demo mode (devnet play money; server src/demo/devnet.ts) ---

export interface DemoLeg {
  coinId: string
  symbol: string
  name: string
  weight: number
  usdIn: number
  mainnetMint: string
  devnetMint: string
  decimals: number
  /** Mock tokens minted to the wallet: what a live mainnet Jupiter quote gives for usdIn. */
  amountOut: number
  amountOutRaw: string
  amountSource: 'jupiter' | 'price'
  priceImpact: number | null
  route: string[]
}

export interface DemoBuild {
  cluster: 'devnet'
  categoryId: string
  categoryName?: string
  builtAt: string
  userPublicKey: string
  feePayer: string
  input: { asset: 'USDC'; mint: string; amountUsd: number; amount: number }
  legs: DemoLeg[]
  /** ONE transaction, base64, already signed by the demo treasury (fee payer); the wallet signs second. */
  transaction: string
  lastValidBlockHeight: number
  balances: { usdc: number }
  warnings: string[]
}

export interface DemoHolding {
  coinId: string
  symbol: string
  name: string
  mainnetMint: string
  devnetMint: string
  amount: number
  amountRaw: string
  decimals: number
  /** Real mainnet price (CoinGecko) and the holding's value at it. */
  priceUsd: number | null
  valueUsd: number | null
  themes: { id: string; name: string }[]
}

export interface DemoPortfolio {
  cluster: 'devnet'
  owner: string
  snapshotUpdatedAt: string | null
  usdc: number
  holdings: DemoHolding[]
  totalUsd: number
  /** Mainnet mints the server could look up this time (a coin outside it may be held but not listed). */
  knownMints?: string[]
}

export interface DemoFaucet {
  signature: string
  amount: number
  balance: number
  mint: string
  /** The wallet holds a Seeker Genesis Token: it got the Seeker amount. */
  seeker?: boolean
}

/** GET /identity/:owner (mainnet reads, also in Demo mode). */
export interface SeekerIdentity {
  owner: string
  /** Holds a Seeker Genesis Token. */
  seeker: boolean
  sgtMint: string | null
  /** "alice.skr" */
  skrName: string | null
  checkedAt: string
}

/** GET /siws/payload: the Sign In With Solana message fields, for MWA authorize's sign_in_payload. */
export interface SignInPayload {
  domain: string
  statement: string
  uri: string
  version: string
  nonce: string
  issuedAt: string
  expirationTime: string
}

/** MWA authorize's sign_in_result (base64 fields). */
export interface SignInResult {
  address: string
  signed_message: string
  signature: string
  signature_type?: string
}

export interface SignInVerified {
  verified: true
  address: string
  identity: SeekerIdentity | null
}

export interface CoinFailure {
  check: string
  /** "pool too small" */
  short: string
  plain: string
}

/** Guardian (POST /demo/check): a held coin in the latest snapshot. */
export interface CoinStatus {
  coinId: string
  symbol: string
  name: string
  mint: string
  priceUsd: number | null
  /** CoinGecko 24-hour and 7-day price change (fractions), when known. */
  change24h?: number | null
  change7d?: number | null
  status: 'pass' | 'fail' | 'unknown'
  failures: CoinFailure[]
}

export interface ThemeStatus {
  id: string
  name: string
  trend: 'Rising' | 'Steady' | 'Fading' | null
  vsSolana7d: number | null
  buyable: boolean
  note?: string
}

export interface DemoCheck {
  snapshotUpdatedAt: string
  coins: Record<string, CoinStatus | null>
  themes: Record<string, ThemeStatus>
}

/** GET /news/:categoryId: headlines about a theme's coins (supporting buzz; not part of heat). */
export interface NewsItem {
  title: string
  url: string
  source: string
  postedAt: string
  image: string | null
  coinIds: string[]
}

export interface ThemeNews {
  categoryId: string
  /** Distinct stories about the theme's coins in the last 7 days. */
  weekCount: number
  items: NewsItem[]
  /** False when the server has no news access: hide everything news-related. */
  available: boolean
}

export interface CashOutLeg {
  symbol: string
  name: string
  mainnetMint: string
  devnetMint: string
  amount: number
  amountRaw: string
  usdOut: number
  usdSource: 'jupiter' | 'price'
}

export interface CashOut {
  cluster: 'devnet'
  legs: CashOutLeg[]
  usdcOut: number
  /** ONE transaction, treasury-signed; the wallet signs second. */
  transaction: string
  lastValidBlockHeight: number
  warnings: string[]
}

export interface WatchCoin {
  coinId: string
  symbol: string
  name: string
  mint?: string
  passed: boolean
  plain: string[]
  failures: CoinFailure[]
}

export interface WatchlistDetail {
  updatedAt: string
  id: string
  name: string
  trend: 'Rising' | 'Steady' | 'Fading'
  vsSolana7d: number
  needed: number
  passing: number
  /** "Forming: 2 safe coins so far; an orbit needs 3. Not open for launch yet." */
  banner: string
  passed: WatchCoin[]
  failedGroups: { check: string; title: string; coins: WatchCoin[] }[]
}

// --- Charts (server src/engine/charts.ts; CoinGecko onchain OHLCV) ---

export type BasketTf = '7d' | '30d'

// --- Price charts of any CoinGecko coin (server src/engine/priceChart.ts; /coins/{id}/ohlc and market_chart) ---

export type PriceRange = '1d' | '7d' | '1m' | '3m' | '1y'
export type PriceKind = 'line' | 'candles'

/** `t` is the candle's close time in unix ms; prices in USD (CoinGecko /ohlc has no volume). */
export interface PriceCandle {
  t: number
  o: number
  h: number
  l: number
  c: number
}

export interface PricePoint {
  t: number
  p: number
}

export interface PriceChart {
  id: string
  range: PriceRange
  kind: PriceKind
  /** Candle length in ms; 0 for a line. */
  candleMs: number
  candles: PriceCandle[]
  points: PricePoint[]
  /** High and low of the range, and the change first to last as a fraction. */
  stats: { first: number; last: number; high: number; low: number; change: number } | null
  /** Plain-English reason when there is nothing to draw. */
  message?: string
}

export interface SearchPage {
  query: string
  results: SearchHit[]
  page: number
  perPage: number
  total: number
  hasMore: boolean
  /** CoinGecko was busy: these are the last good results. */
  stale?: boolean
}

export interface BasketChart {
  categoryId: string
  name: string
  tf: BasketTf
  /** The basket and SOL, both starting at 100. */
  points: { t: number; basket: number; sol: number | null }[]
  change: { basket: number | null; sol: number | null }
  coins: { symbol: string; mint: string; weight: number; included: boolean }[]
  message?: string
}

// --- Check any coin (server src/engine/coinCheck.ts) ---

export interface SearchHit {
  id: string
  name: string
  symbol: string
  thumb: string | null
  marketCapRank: number | null
  priceUsd: number | null
  change24h: number | null
  /** null: not on Solana (shown greyed). */
  mint: string | null
  onSolana: boolean
}

export interface CoinCheck {
  id: string
  name: string
  symbol: string
  image: string | null
  mint: string | null
  onSolana: boolean
  priceUsd: number | null
  /** Fractions. */
  change: { h24: number | null; d7: number | null; d30: number | null }
  marketCapUsd: number | null
  volume24hUsd: number | null
  verdict: {
    basketSafe: boolean
    title: string
    summary: string
    checks: (CheckResult & { plain: string })[]
    exitTestUsd: number
  } | null
  themes: { id: string; name: string }[]
  checkedAt: string
  message?: string
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The error response's body (e.g. `legs` of a 422 no_ready_swaps). */
    readonly body?: Record<string, unknown> | null,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit, fetcher: typeof fetch = fetch): Promise<T> {
  let res: Response
  try {
    res = await fetcher(`${AppConfig.apiUrl}${path}`, {
      ...init,
      headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    })
  } catch {
    throw new ApiError(0, `Can't reach the server at ${AppConfig.apiUrl}`)
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) {
    const msg = body?.error ?? `Server error (HTTP ${res.status})`
    throw new ApiError(
      res.status,
      res.status === 503 ? 'The server is still preparing the orbits. Try again in a minute.' : msg,
      body as Record<string, unknown> | null,
    )
  }
  return body as T
}

export const api = {
  // The lean list (only what the cards draw, sparklines precomputed by the server).
  narratives: (fetcher?: typeof fetch) => request<NarrativesResponse>('/narratives?lite=1', undefined, fetcher),
  basket: (id: string, fetcher?: typeof fetch) =>
    request<Basket>(`/baskets/${encodeURIComponent(id)}`, undefined, fetcher),
  buildSwap: (
    body: {
      userPublicKey: string
      inputMint: string
      /** The whole basket's size; each coin gets its weight's share, with or without coinIds. */
      amountUsd: number
      categoryId: string
      /** Only these coins of the basket. */
      coinIds?: string[]
      /** Legacy transactions without address lookup tables (simpler routes; a wallet diagnostic). */
      simpleRoutes?: boolean
    },
    fetcher?: typeof fetch,
  ) => request<SwapBuild>('/swap/build', { method: 'POST', body: JSON.stringify(body) }, fetcher),
  demoFaucet: (userPublicKey: string, fetcher?: typeof fetch) =>
    request<DemoFaucet>('/demo/faucet', { method: 'POST', body: JSON.stringify({ userPublicKey }) }, fetcher),
  demoBuild: (body: { userPublicKey: string; categoryId: string; amountUsd: number }, fetcher?: typeof fetch) =>
    request<DemoBuild>('/demo/swap/build', { method: 'POST', body: JSON.stringify(body) }, fetcher),
  demoStatus: (signatures: string[], fetcher?: typeof fetch) =>
    request<{ statuses: SwapStatus[] }>(
      '/demo/swap/status',
      { method: 'POST', body: JSON.stringify({ signatures }) },
      fetcher,
    ),
  watchlist: (id: string, fetcher?: typeof fetch) =>
    request<WatchlistDetail>(`/watchlist/${encodeURIComponent(id)}`, undefined, fetcher),
  demoCheck: (body: { categoryIds: string[]; mints: string[] }, fetcher?: typeof fetch) =>
    request<DemoCheck>('/demo/check', { method: 'POST', body: JSON.stringify(body) }, fetcher),
  demoCashOut: (
    body: { userPublicKey: string; coins: { mainnetMint: string; amountRaw: string }[] },
    fetcher?: typeof fetch,
  ) => request<CashOut>('/demo/cashout/build', { method: 'POST', body: JSON.stringify(body) }, fetcher),
  demoPortfolio: (owner: string, fetcher?: typeof fetch) =>
    request<DemoPortfolio>(`/demo/portfolio/${encodeURIComponent(owner)}`, undefined, fetcher),
  identity: (owner: string, fetcher?: typeof fetch) =>
    request<SeekerIdentity>(`/identity/${encodeURIComponent(owner)}`, undefined, fetcher),
  siwsPayload: (fetcher?: typeof fetch) => request<SignInPayload>('/siws/payload', undefined, fetcher),
  siwsVerify: (body: { payload: SignInPayload; result: SignInResult }, fetcher?: typeof fetch) =>
    request<SignInVerified>('/siws/verify', { method: 'POST', body: JSON.stringify(body) }, fetcher),
  /** Units of USD / INR / EUR per 1 USD (CoinGecko /exchange_rates). */
  fx: (fetcher?: typeof fetch) => request<{ base: 'usd'; rates: Record<string, number> }>('/fx', undefined, fetcher),
  news: (categoryId: string, fetcher?: typeof fetch) =>
    request<ThemeNews>(`/news/${encodeURIComponent(categoryId)}`, undefined, fetcher),
  /** A coin's own colour from its CoinGecko logo ("#rrggbb"), or null. */
  coinColor: (image: string, fetcher?: typeof fetch) =>
    request<{ color: string | null }>(`/coin-color?image=${encodeURIComponent(image)}`, undefined, fetcher),
  priceChart: (id: string, range: PriceRange, kind: PriceKind, fetcher?: typeof fetch) =>
    request<PriceChart>(`/chart/price/${encodeURIComponent(id)}?range=${range}&kind=${kind}`, undefined, fetcher),
  basketChart: (categoryId: string, tf: BasketTf, fetcher?: typeof fetch) =>
    request<BasketChart>(`/chart/basket/${encodeURIComponent(categoryId)}?tf=${tf}`, undefined, fetcher),
  search: (q: string, page = 1, fetcher?: typeof fetch) =>
    request<SearchPage>(`/search?q=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ''}`, undefined, fetcher),
  coin: (id: string, fetcher?: typeof fetch) =>
    request<CoinCheck>(`/coin/${encodeURIComponent(id)}`, undefined, fetcher),
  swapStatus: (signatures: string[], fetcher?: typeof fetch) =>
    request<{ statuses: SwapStatus[] }>(
      '/swap/status',
      { method: 'POST', body: JSON.stringify({ signatures }) },
      fetcher,
    ),
}
