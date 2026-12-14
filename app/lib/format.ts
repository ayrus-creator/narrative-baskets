import { fromUint8Array, toUint8Array } from 'js-base64'
import { getDisplay, HIDDEN, money } from '@/lib/money'
import type {
  BasketToken,
  CheckResult,
  HeatLabel,
  RejectedToken,
  RiskLevel,
  SwapBuild,
  SwapLeg,
  SwapStatus,
} from '@/lib/api'

export const pct = (f: number | null | undefined, digits = 1) => (f == null ? '–' : `${(f * 100).toFixed(digits)}%`)

/** Small costs need more precision: 0.27%, "under 0.01%" (never a bare 0%). */
export const costPct = (f: number | null | undefined) => {
  if (f == null) return '–'
  const v = Math.max(0, f)
  if (v < 0.0001) return 'under 0.01%'
  return `${+(v * 100).toFixed(2)}%`
}

/** HOT / WARM / COOLING in plain words. */
export const trendWord: Record<HeatLabel, 'Rising' | 'Steady' | 'Fading'> = {
  HOT: 'Rising',
  WARM: 'Steady',
  COOLING: 'Fading',
}

/** "-2.1% vs Solana this week" (the theme's 7-day change minus Solana's). */
export const vsSolana = (rel: number | null | undefined) =>
  rel == null ? null : `${rel >= 0 ? '+' : '−'}${Math.abs(rel * 100).toFixed(1)}% vs Solana this week`

export const TREND_EXPLAINER =
  'How the planet’s coins did this week compared with the Solana market as a whole. Rising: clearly beating ' +
  'Solana, with most of its coins up. Steady: about in line. Fading: falling behind. It describes the past ' +
  'week, not a prediction.'

/** "+$1.20 (+4.3%)" */
export function signedUsd(n: number): string {
  if (getDisplay().hidden) return HIDDEN
  const sign = n > 0.004 ? '+' : n < -0.004 ? '−' : ''
  return `${sign}${usd(Math.abs(n))}`
}
export const signedPct = (f: number | null) =>
  f == null || !Number.isFinite(f) ? '' : `${f > 0.0004 ? '+' : f < -0.0004 ? '−' : ''}${Math.abs(f * 100).toFixed(1)}%`

/** A USD value in the display currency (lib/money.ts): "$12.40", "₹1,050", or "****" when hidden. */
export const usd = (n: number) => money(n)

/** A demo USDC token amount: "3.50" (not converted; hidden when amounts are). */
export const usdcAmount = (n: number) => (getDisplay().hidden ? HIDDEN : n.toFixed(2))

/** Up to 6 significant digits, no exponent. */
export const amount = (n: number | null | undefined) => {
  if (n == null) return '–'
  if (n >= 1000) return Math.round(n).toLocaleString('en-US')
  return String(+n.toPrecision(6))
}

export const riskLabel: Record<RiskLevel, string> = {
  LOW: 'Low risk',
  MODERATE: 'Moderate risk',
  HIGH: 'High risk',
  VERY_HIGH: 'Very high risk',
}

export const shortAddress = (a: string) => (a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a)

/** Solscan links; `devnet` adds ?cluster=devnet (Demo mode). */
export const solscanTx = (signature: string, devnet = false) =>
  `https://solscan.io/tx/${signature}${devnet ? '?cluster=devnet' : ''}`
export const solscanAccount = (address: string, devnet = false) =>
  `https://solscan.io/account/${address}${devnet ? '?cluster=devnet' : ''}`

/** "just now", "5 min ago", "2 h ago", "3 d ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86_400)} d ago`
}

/** Selling cost of a basket coin now: Jupiter's price impact on the position. */
export const sellCost = (t: BasketToken) => t.exit.quote.priceImpact

/** For a rejected coin: only the sentences that explain the rejection (failed checks and the stage note). */
export function rejectionReasons(r: Pick<RejectedToken, 'checks' | 'plain'>): string[] {
  const out = r.plain.filter((_, i) => i >= r.checks.length || (r.checks[i] as CheckResult).status === 'fail')
  return out.length ? out : r.plain
}

export const stageLabel: Record<RejectedToken['stage'], string> = {
  safety: 'Failed a safety check',
  history: 'Too little price history',
  exit: 'Too costly to sell',
  not_selected: 'Passed, not picked',
}

export type LegResult =
  | { leg: SwapLeg; state: 'not_sent'; reason: string }
  /** The wallet timed out; the app is looking for this transaction on-chain. */
  | { leg: SwapLeg; state: 'searching' }
  | { leg: SwapLeg; state: SwapStatus['state']; signature: string; error?: string }

/**
 * Pair each built leg with its signature (ready legs, in order) and on-chain status. `sendErrors`
 * (same order as `signatures`) says why a transaction wasn't sent, where it wasn't.
 */
export function legResults(
  legs: SwapLeg[],
  signatures: string[],
  statuses: SwapStatus[],
  sendErrors: (string | undefined)[] = [],
  searching = false,
): LegResult[] {
  let i = 0
  return legs.map((leg) => {
    if (leg.status !== 'ready') return { leg, state: 'not_sent', reason: leg.error ?? 'could not be prepared' }
    const k = i++
    const signature = signatures[k]
    if (!signature) {
      if (searching && !sendErrors[k]) return { leg, state: 'searching' }
      return { leg, state: 'not_sent', reason: sendErrors[k] ?? 'the wallet did not return a signature' }
    }
    const st = statuses.find((s) => s.signature === signature)
    return { leg, signature, state: st?.state ?? 'pending', ...(st?.err ? { error: errorText(st.err) } : {}) }
  })
}

export const settled = (r: LegResult) => r.state === 'confirmed' || r.state === 'failed' || r.state === 'not_sent'

/**
 * Turn an on-chain error object into a short sentence. Custom error 6001 is Jupiter's
 * SlippageToleranceExceeded (from the Jupiter program's on-chain IDL).
 */
export function errorText(err: unknown): string {
  const s = typeof err === 'string' ? err : JSON.stringify(err)
  if (/"Custom":6001\b/.test(s))
    return 'Price moved more than 1% (slippage), so nothing was bought; only the network fee was paid.'
  return 'The network rejected this transaction, so nothing was bought; only the network fee was paid.'
}

/**
 * Whether a rebuilt quote can go straight to the wallet without showing the preview again: the same
 * coins are ready, in the same order, and no coin's guaranteed minimum dropped by more than 1%.
 */
export function sameDeal(previewed: SwapBuild, fresh: SwapBuild): boolean {
  const ready = (b: SwapBuild) => b.legs.filter((l) => l.status === 'ready')
  const a = ready(previewed)
  const b = ready(fresh)
  if (a.length !== b.length || a.some((l, i) => l.coinId !== b[i]!.coinId)) return false
  if (fresh.input.asset !== previewed.input.asset || fresh.input.amountUsd !== previewed.input.amountUsd) return false
  return a.every((l, i) => {
    const before = l.minimumOut
    const after = b[i]!.minimumOut
    return before == null || after == null || after >= before * 0.99
  })
}

/** Validate the amount typed on the buy screen. */
export function parseAmount(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const v = Number(text.replace(',', '.').replace(/[$\s]/g, ''))
  if (!text.trim() || !Number.isFinite(v)) return { ok: false, error: 'Enter an amount in dollars' }
  if (v < 1) return { ok: false, error: 'Minimum $1' }
  if (v > 1000) return { ok: false, error: 'Maximum $1,000' }
  return { ok: true, value: Math.round(v * 100) / 100 }
}

/** Base64 -> bytes (React Native has no Buffer). */
export const base64ToBytes = (b64: string): Uint8Array => toUint8Array(b64)
export const bytesToBase64 = (bytes: Uint8Array): string => fromUint8Array(bytes)

/** The coin verdict in Orbit words, whatever the server's title (older servers say "Basket-safe"). */
export const verdictTitle = (safe: boolean) => (safe ? 'Orbit-safe' : 'Can’t hold orbit')
