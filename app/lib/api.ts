import { AppConfig } from '@/constants/app-config'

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

export interface Narrative {
  id: string
  name: string
  flag: 'basketable' | 'no_safe_basket' | 'hot_no_safe_basket' | 'watchlist'
  solanaTokenCount: number
  heat: { label: HeatLabel; score: number }
  gates: { passed: number; failed: number; topFailureReasons: FailureReason[] }
  basket?: { tokens: { coinId: string; symbol: string; weight: number }[] } | null
  riskometer?: { level: RiskLevel; basketVolatility: number } | null
  basketExitCost?: number | null
  duplicate_of?: string
  reason?: string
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
  heat: { label: HeatLabel; score: number }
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
      res.status === 503 ? 'The server is still preparing baskets. Try again in a minute.' : msg,
      body as Record<string, unknown> | null,
    )
  }
  return body as T
}

export const api = {
  narratives: (fetcher?: typeof fetch) => request<NarrativesResponse>('/narratives', undefined, fetcher),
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
  swapStatus: (signatures: string[], fetcher?: typeof fetch) =>
    request<{ statuses: SwapStatus[] }>(
      '/swap/status',
      { method: 'POST', body: JSON.stringify({ signatures }) },
      fetcher,
    ),
}
