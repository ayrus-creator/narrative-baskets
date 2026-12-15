import { ApiError } from '@/lib/api'
import { describeMwaError, mwaErrorDetail } from '@/lib/mwa'

/**
 * Every error the app shows is a plain sentence; the technical text (server message, wallet code) is kept
 * apart, behind "Show details" (components/error-box.tsx).
 */
export interface PlainError {
  text: string
  detail?: string
  /** The wallet needs demo USDC: offer the faucet. */
  needsUsdc?: boolean
}

/** Server errors (by HTTP status and code) in plain words. */
function fromApi(e: ApiError): PlainError {
  const code = typeof e.body?.code === 'string' ? e.body.code : undefined
  const detail = `${e.status || 'network'}${code ? ` ${code}` : ''}: ${e.message}`
  switch (code) {
    case 'insufficient_balance':
      return {
        text: "You don't have enough demo USDC for this. Get free demo USDC and try again.",
        detail,
        needsUsdc: true,
      }
    case 'demo_disabled':
      return { text: "Demo mode isn't switched on on the server yet.", detail }
    case 'treasury_empty':
      return { text: 'The demo is out of test funds for a moment. Please try again later.', detail }
    case 'faucet_balance_high':
      return { text: 'You already have plenty of demo USDC.', detail }
    case 'nothing_to_sell':
      return { text: "This wallet doesn't hold these coins any more, so there's nothing to cash out.", detail }
    case 'no_ready_swaps':
      return { text: 'None of the coins can be traded right now. Please try again in a minute.', detail }
    case 'simulation_failed':
      return { text: "The transaction wouldn't go through right now. Please try again in a minute.", detail }
    case 'search_busy':
      return { text: 'Search is busy right now. Try again in a few seconds.', detail }
  }
  if (e.status === 0) return { text: "Can't reach the server. Check your internet connection and try again.", detail }
  if (e.status === 429) return { text: "You're going a bit fast. Please wait a minute and try again.", detail }
  if (e.status === 503) return { text: 'The server is still loading the latest prices. Try again in a minute.', detail }
  if (e.status === 404) return { text: "This orbit isn't available right now.", detail }
  if (e.status >= 500) return { text: 'Something went wrong on the server. Please try again.', detail }
  return { text: 'That request was turned down. Please try again.', detail }
}

/** Wallet (Mobile Wallet Adapter) errors in plain words. */
export const walletError = (e: unknown): PlainError => ({ text: describeMwaError(e), detail: mwaErrorDetail(e) })

export function plainError(e: unknown): PlainError {
  if (e instanceof ApiError) return fromApi(e)
  return walletError(e)
}

/** Worth retrying by itself: no connection, the server waking up or busy. */
export function isTransient(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false
  return e.status === 0 || e.status === 429 || e.status === 502 || e.status === 503 || e.status === 504
}

/** Queries retry transient failures for about five minutes (the free server can take a minute to wake). */
export const retryTransient = (failureCount: number, e: unknown) => isTransient(e) && failureCount < 30
export const retryDelay = (attempt: number) => Math.min(2_000 * 2 ** attempt, 15_000)
