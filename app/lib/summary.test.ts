import { afterEach, describe, expect, it } from 'vitest'
import type { DemoCheck, Narrative } from '@/lib/api'
import { signedUsd, usd, usdcAmount } from '@/lib/format'
import { HIDDEN, money, rateFor, secret, setDisplay } from '@/lib/money'
import type { Purchase } from '@/lib/purchases'
import { bookSummary, changeMap, shareHeadline, themeMovers, themeOfTheDay, weeklyDigest } from '@/lib/summary'

afterEach(() => setDisplay({ currency: 'usd', rate: 1, hidden: false }))

describe('currency and hidden amounts', () => {
  it('formats USD values in the chosen currency at the given rate', () => {
    expect(money(12.4)).toBe('$12.40')
    expect(money(1234.4)).toBe('$1,234')
    expect(money(12.4, { currency: 'inr', rate: 84.5, hidden: false })).toBe('₹1,048')
    expect(money(1500, { currency: 'inr', rate: 84.5, hidden: false })).toBe('₹1,26,750')
    expect(money(10, { currency: 'eur', rate: 0.92, hidden: false })).toBe('€9.20')
    expect(money(-0.47)).toBe('-$0.47')
  })

  it('every value, signed value and demo USDC amount turns into **** when hidden', () => {
    setDisplay({ currency: 'eur', rate: 0.92, hidden: true })
    expect(usd(5)).toBe(HIDDEN)
    expect(signedUsd(-2)).toBe(HIDDEN)
    expect(usdcAmount(3.5)).toBe(HIDDEN)
    expect(secret(25)).toBe(HIDDEN)
    setDisplay({ currency: 'eur', rate: 0.92, hidden: false })
    expect(usd(5)).toBe('€4.60')
    expect(usdcAmount(3.5)).toBe('3.50')
  })

  it('rateFor: USD is 1; a missing or bad rate is null', () => {
    expect(rateFor('usd', undefined)).toBe(1)
    expect(rateFor('inr', { usd: 1, inr: 84.5 })).toBe(84.5)
    expect(rateFor('eur', { usd: 1 })).toBeNull()
    expect(rateFor('eur', { eur: 0 })).toBeNull()
  })
})

const NOW = Date.parse('2026-12-14T12:00:00Z')
const purchase = (o: Partial<Purchase>): Purchase => ({
  id: 'p1',
  categoryId: 'ai',
  categoryName: 'AI',
  boughtAt: '2026-11-01T00:00:00Z',
  paidUsd: 10,
  coins: [
    { symbol: 'A', name: 'A', mainnetMint: 'a', amount: 10, amountRaw: '10' },
    { symbol: 'B', name: 'B', mainnetMint: 'b', amount: 5, amountRaw: '5' },
  ],
  ...o,
})
const CHECK = {
  snapshotUpdatedAt: '',
  themes: {},
  coins: {
    a: { priceUsd: 1, change24h: 0.25, change7d: 1 },
    b: { priceUsd: 2, change24h: 0, change7d: null },
  },
} as unknown as DemoCheck
const prices = new Map([
  ['a', 1],
  ['b', 2],
])

describe('book summary', () => {
  it('value now, and its change today and this week from each coin’s price change', () => {
    const s = bookSummary([purchase({})], prices, changeMap(CHECK), NOW)
    // A: $10 now, +25% today -> was $8 (+$2); +100% this week -> was $5 (+$5). B: $10, flat.
    expect(s).toMatchObject({ baskets: 1, valueUsd: 20, paidUsd: 10, todayUsd: 2, weekUsd: 5 })
    expect(s.todayPct).toBeCloseTo(2 / 18)
    expect(s.weekPct).toBeCloseTo(5 / 15)
  })

  it('a basket bought inside the window counts only since its purchase; cashed-out ones are left out', () => {
    const fresh = purchase({ id: 'p2', boughtAt: '2026-12-14T06:00:00Z', paidUsd: 19 })
    const closed = purchase({ id: 'p3', cashedOut: { at: '', signature: '', usdcOut: 1 } })
    const s = bookSummary([fresh, closed], prices, changeMap(CHECK), NOW)
    expect(s).toMatchObject({ baskets: 1, valueUsd: 20, todayUsd: 1, weekUsd: 1 })
  })

  it('no change data: today and week are unknown', () => {
    const s = bookSummary([purchase({})], prices, new Map(), NOW)
    expect(s.todayUsd).toBeNull()
    expect(s.weekPct).toBeNull()
  })
})

describe('weekly digest', () => {
  const fmt = (n: number) => `$${n.toFixed(2)}`
  const signed = (n: number) => `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(2)}`
  const pct = (f: number | null) => `${((f ?? 0) * 100).toFixed(1)}%`
  const s = bookSummary([purchase({})], prices, changeMap(CHECK), NOW)

  it('the week and the guardian warnings', () => {
    const d = weeklyDigest(
      s,
      [{ key: 'k', purchaseId: 'p1', text: 'B no longer passes: pool too small. Consider leaving orbit.' }],
      fmt,
      signed,
      pct,
    )
    expect(d).toEqual({
      title: 'Your orbits this week',
      body: '1 orbit worth $20.00, +$5.00 (33.3%) this week. 1 guardian warning: B no longer passes: pool too small. Consider leaving orbit.',
    })
  })

  it('names the themes that heated up or cooled down most against SOL', () => {
    const t = (name: string, rs?: number) =>
      ({ id: name, name, heat: { label: 'WARM', score: 0, relativeStrength: rs } }) as Narrative
    const movers = themeMovers([
      t('AI', 0.12),
      t('Meme', -0.2),
      t('Flat', 0.01),
      t('DePIN', 0.06),
      t('Games', 0.3),
      t('X'),
    ])
    expect(movers).toEqual({ up: ['Games', 'AI'], down: ['Meme'] })
    expect(weeklyDigest(s, [], fmt, signed, pct, movers)!.body).toBe(
      '1 orbit worth $20.00, +$5.00 (33.3%) this week. Heating up: Games, AI. Cooling down: Meme. No guardian warnings: every moon still passes the safety checks.',
    )
    // Nothing held, but themes moved: still worth a digest.
    expect(weeklyDigest(bookSummary([], prices, new Map()), [], fmt, signed, pct, movers)!.body).toBe(
      'Heating up: Games, AI. Cooling down: Meme.',
    )
  })

  it('no warnings says so; nothing held, no digest', () => {
    expect(weeklyDigest(s, [], fmt, signed, pct)!.body).toMatch(/No guardian warnings/)
    expect(weeklyDigest(bookSummary([], prices, new Map()), [], fmt, signed, pct)).toBeNull()
  })
})

describe('theme of the day and the share headline', () => {
  const n = (id: string, label: 'HOT' | 'WARM', score: number, coins = 4): Narrative =>
    ({
      id,
      name: id,
      flag: 'basketable',
      solanaTokenCount: 10,
      heat: { label, score },
      gates: { passed: coins, failed: 0, topFailureReasons: [] },
      basket: { tokens: Array.from({ length: coins }, (_, i) => ({ coinId: `${i}`, symbol: `S${i}`, weight: 0.25 })) },
    }) as Narrative

  it('picks the top Rising buyable theme, else the top buyable one', () => {
    expect(themeOfTheDay([n('warm', 'WARM', 0.9), n('hot1', 'HOT', 0.6), n('hot2', 'HOT', 0.8)])?.id).toBe('hot2')
    expect(themeOfTheDay([n('w1', 'WARM', 0.3), n('w2', 'WARM', 0.5)])?.id).toBe('w2')
    expect(themeOfTheDay([n('empty', 'HOT', 1, 0)])).toBeNull()
  })

  it('"I’m in the AI orbit: 4 moons, 33 couldn’t hold orbit"', () => {
    expect(shareHeadline('AI', 4, 33)).toBe('I’m in the AI orbit: 4 moons, 33 couldn’t hold orbit')
    expect(shareHeadline('Meme', 1, null, false)).toBe('Check out the Meme orbit: 1 moon')
  })
})
