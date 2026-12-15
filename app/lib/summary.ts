import type { DemoCheck, Narrative } from '@/lib/api'
import { trendWord } from '@/lib/format'
import { GuardianWarning, Purchase, valuePurchase } from '@/lib/purchases'

/**
 * Pure summaries of the demo book for the home-screen widgets, the weekly digest and the share card.
 * Values are USD; callers format them (lib/money.ts).
 */

export interface PriceChange {
  /** 24-hour price change (fraction). */
  d1: number | null
  /** 7-day price change (fraction). */
  d7: number | null
}

/** Mainnet mint -> CoinGecko 24 h / 7 d price change, from the guardian's snapshot index. */
export function changeMap(check: DemoCheck | undefined): Map<string, PriceChange> {
  const out = new Map<string, PriceChange>()
  for (const [mint, c] of Object.entries(check?.coins ?? {})) {
    if (c) out.set(mint, { d1: c.change24h ?? null, d7: c.change7d ?? null })
  }
  return out
}

export interface BookSummary {
  /** Open baskets. */
  baskets: number
  /** Value of the open baskets now (priced coins only). */
  valueUsd: number
  paidUsd: number
  /** Change of that value over the last 24 h / 7 d (from each coin's price change); null if unknown. */
  todayUsd: number | null
  todayPct: number | null
  weekUsd: number | null
  weekPct: number | null
}

/** A value's change over a window, from its price change: v − v / (1 + c). */
const delta = (v: number, c: number) => v - v / (1 + c)
const DAY = 86_400_000

export function bookSummary(
  purchases: Purchase[],
  prices: Map<string, number>,
  changes: Map<string, PriceChange>,
  now = Date.now(),
): BookSummary {
  const open = purchases.filter((p) => !p.cashedOut)
  let valueUsd = 0
  let paidUsd = 0
  let today = 0
  let week = 0
  let todayKnown = false
  let weekKnown = false
  for (const p of open) {
    paidUsd += p.paidUsd
    const v = valuePurchase(p, prices)
    const age = now - Date.parse(p.boughtAt)
    // A basket bought inside the window only changed since it was bought: what it's worth minus what it cost.
    const sinceBuy = v.valueUsd != null ? v.valueUsd - p.paidUsd : null
    let d1 = 0
    let d7 = 0
    let d1Known = false
    let d7Known = false
    for (const c of v.coins) {
      if (c.valueUsd == null) continue
      valueUsd += c.valueUsd
      const ch = changes.get(c.mainnetMint)
      if (ch?.d1 != null && ch.d1 > -1) {
        d1 += delta(c.valueUsd, ch.d1)
        d1Known = true
      }
      if (ch?.d7 != null && ch.d7 > -1) {
        d7 += delta(c.valueUsd, ch.d7)
        d7Known = true
      }
    }
    if (age < DAY && sinceBuy != null) [d1, d1Known] = [sinceBuy, true]
    if (age < 7 * DAY && sinceBuy != null) [d7, d7Known] = [sinceBuy, true]
    if (d1Known) [today, todayKnown] = [today + d1, true]
    if (d7Known) [week, weekKnown] = [week + d7, true]
  }
  const pct = (d: number) => (valueUsd - d > 0 ? d / (valueUsd - d) : null)
  return {
    baskets: open.length,
    valueUsd,
    paidUsd,
    todayUsd: todayKnown ? today : null,
    todayPct: todayKnown ? pct(today) : null,
    weekUsd: weekKnown ? week : null,
    weekPct: weekKnown ? pct(week) : null,
  }
}

/** The top Rising buyable theme (highest trend score), else the top buyable one; null when none. */
export function themeOfTheDay(narratives: Narrative[]): Narrative | null {
  const listed = narratives.filter((n) => !n.duplicate_of && (n.basket?.tokens.length ?? 0) > 0)
  const rising = listed.filter((n) => n.heat.label === 'HOT')
  const pool = rising.length ? rising : listed
  return [...pool].sort((a, b) => b.heat.score - a.heat.score)[0] ?? null
}

export const themeLine = (n: Narrative) =>
  `${trendWord[n.heat.label]} · ${n.basket?.tokens.length ?? 0} moons: ${(n.basket?.tokens ?? [])
    .slice(0, 4)
    .map((t) => t.symbol)
    .join(' · ')}`

/**
 * The weekly digest: "Your baskets this week" with the week's change, and any guardian warnings.
 * `fmt` formats a USD value (currency and "hide amounts" applied); `signed` a signed one.
 */
/** Themes that moved most against SOL this week (at least 5 points either way), two each way. */
export const MOVER_MIN = 0.05
export function themeMovers(narratives: Narrative[]): { up: string[]; down: string[] } {
  const rs = narratives.filter((n) => n.heat.relativeStrength != null && Number.isFinite(n.heat.relativeStrength))
  const by = (dir: 1 | -1) =>
    rs
      .filter((n) => dir * n.heat.relativeStrength! >= MOVER_MIN)
      .sort((a, b) => dir * (b.heat.relativeStrength! - a.heat.relativeStrength!))
      .slice(0, 2)
      .map((n) => n.name)
  return { up: by(1), down: by(-1) }
}

export function weeklyDigest(
  s: BookSummary,
  warnings: GuardianWarning[],
  fmt: (usd: number) => string,
  signed: (usd: number) => string,
  pct: (f: number | null) => string,
  movers: { up: string[]; down: string[] } = { up: [], down: [] },
): { title: string; body: string } | null {
  const moved = movers.up.length > 0 || movers.down.length > 0
  if (s.baskets === 0 && warnings.length === 0 && !moved) return null
  const lines: string[] = []
  if (s.baskets > 0) {
    const week =
      s.weekUsd != null ? `${signed(s.weekUsd)}${s.weekPct != null ? ` (${pct(s.weekPct)})` : ''} this week` : null
    lines.push(
      `${s.baskets} ${s.baskets === 1 ? 'orbit' : 'orbits'} worth ${fmt(s.valueUsd)}${week ? `, ${week}` : ''}.`,
    )
  }
  if (moved) {
    const parts = [
      movers.up.length ? `Heating up: ${movers.up.join(', ')}.` : '',
      movers.down.length ? `Cooling down: ${movers.down.join(', ')}.` : '',
    ]
    lines.push(parts.filter(Boolean).join(' '))
  }
  if (warnings.length) {
    lines.push(`${warnings.length} guardian ${warnings.length === 1 ? 'warning' : 'warnings'}: ${warnings[0]!.text}`)
  } else if (s.baskets > 0) lines.push('No guardian warnings: every moon still passes the safety checks.')
  return { title: 'Your orbits this week', body: lines.join(' ') }
}

/** The share card's headline: "I’m in the AI orbit: 4 moons, 33 couldn’t hold orbit". */
export function shareHeadline(themeName: string, safeCoins: number, rejected: number | null, bought = true): string {
  const moons = `${safeCoins} ${safeCoins === 1 ? 'moon' : 'moons'}`
  const left = rejected != null ? `, ${rejected} couldn’t hold orbit` : ''
  return `${bought ? 'I’m in' : 'Check out'} the ${themeName} orbit: ${moons}${left}`
}
