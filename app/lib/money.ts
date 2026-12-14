/**
 * Display currency and "hide amounts". Every value the app shows is computed in USD (prices are USD) and
 * converted here at CoinGecko's exchange rate (server GET /fx, from /exchange_rates). Token amounts
 * ("12.5 demo USDC", "3.2 WIF") are not converted. Module state, set by components/settings-provider.tsx.
 */
export type Currency = 'usd' | 'inr' | 'eur'

export const CURRENCIES: Record<Currency, { symbol: string; name: string; locale: string }> = {
  usd: { symbol: '$', name: 'US dollar', locale: 'en-US' },
  inr: { symbol: '₹', name: 'Indian rupee', locale: 'en-IN' },
  eur: { symbol: '€', name: 'Euro', locale: 'en-US' },
}

export const HIDDEN = '****'

export interface Display {
  currency: Currency
  /** Units of `currency` per 1 USD. */
  rate: number
  hidden: boolean
}

let display: Display = { currency: 'usd', rate: 1, hidden: false }

export const getDisplay = (): Display => display
export function setDisplay(next: Display) {
  display = next
}

export const isCurrency = (v: unknown): v is Currency => v === 'usd' || v === 'inr' || v === 'eur'

/** Rate for `currency` from GET /fx rates; null when unknown (then values stay in USD). */
export function rateFor(currency: Currency, rates: Record<string, number> | undefined): number | null {
  if (currency === 'usd') return 1
  const r = rates?.[currency]
  return r && r > 0 && Number.isFinite(r) ? r : null
}

/** "$12.40", "₹1,050", "€11.41" (whole units from 100 up); "****" when amounts are hidden. */
export function money(nUsd: number, d: Display = display): string {
  if (d.hidden) return HIDDEN
  const c = CURRENCIES[d.currency]
  const n = nUsd * d.rate
  const abs = Math.abs(n)
  const body = abs >= 100 ? Math.round(abs).toLocaleString(c.locale) : abs.toFixed(2)
  return `${n < 0 ? '-' : ''}${c.symbol}${body}`
}

/** A token amount (demo USDC balance) that "hide amounts" hides. */
export const secret = (text: string | number, d: Display = display) => (d.hidden ? HIDDEN : String(text))
