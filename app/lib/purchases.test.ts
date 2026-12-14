import { describe, expect, it } from 'vitest'
import type { DemoBuild, DemoCheck, DemoHolding } from '@/lib/api'
import {
  checkRequest,
  guardianWarnings,
  newWarnings,
  priceMap,
  purchaseFromBuild,
  type Purchase,
  sortPurchases,
  untracked,
  valuePurchase,
} from '@/lib/purchases'

const P: Purchase = {
  id: 's1',
  categoryId: 'ai',
  categoryName: 'AI',
  boughtAt: '2026-12-10T00:00:00.000Z',
  paidUsd: 10,
  coins: [
    { symbol: 'A', name: 'A', mainnetMint: 'a', amount: 2, amountRaw: '2000000' },
    { symbol: 'B', name: 'B', mainnetMint: 'b', amount: 4, amountRaw: '4000000' },
  ],
}
const holding = (mint: string, amount: number, price: number | null): DemoHolding => ({
  coinId: mint,
  symbol: mint.toUpperCase(),
  name: mint,
  mainnetMint: mint,
  devnetMint: `dev${mint}`,
  amount,
  amountRaw: String(amount * 1e6),
  decimals: 6,
  priceUsd: price,
  valueUsd: price == null ? null : amount * price,
  themes: [],
})
const check = (over: Partial<DemoCheck> = {}): DemoCheck => ({
  snapshotUpdatedAt: '',
  coins: {
    a: { coinId: 'a', symbol: 'A', name: 'A', mint: 'a', priceUsd: 3, status: 'pass', failures: [] },
    b: {
      coinId: 'b',
      symbol: 'B',
      name: 'B',
      mint: 'b',
      priceUsd: 1.5,
      status: 'fail',
      failures: [{ check: 'liquidity', short: 'pool too small', plain: 'Pool is small.' }],
    },
  },
  themes: { ai: { id: 'ai', name: 'AI', trend: 'Steady', vsSolana7d: 0, buyable: true } },
  ...over,
})

describe('purchases', () => {
  it('records a buy from its build', () => {
    const build = {
      categoryId: 'ai',
      categoryName: 'AI',
      input: { amount: 5 },
      legs: [{ symbol: 'A', name: 'A', mainnetMint: 'a', amountOut: 2, amountOutRaw: '2000000' }],
    } as unknown as DemoBuild
    expect(purchaseFromBuild(build, 'sig', Date.parse('2026-12-10'))).toMatchObject({
      id: 'sig',
      categoryName: 'AI',
      paidUsd: 5,
      pending: true,
      coins: [{ symbol: 'A', mainnetMint: 'a', amount: 2, amountRaw: '2000000' }],
    })
  })

  it('values a basket at current prices: profit or loss in $ and %', () => {
    const v = valuePurchase(P, priceMap(check()))
    expect(v.valueUsd).toBe(12)
    expect(v.pnlUsd).toBe(2)
    expect(v.pnlPct).toBeCloseTo(0.2)
    expect(valuePurchase(P, new Map([['a', 3]])).valueUsd).toBeNull()
  })

  it('prefers snapshot prices, falls back to the portfolio', () => {
    const m = priceMap(check(), [holding('a', 1, 2), holding('c', 1, 7)])
    expect(m.get('a')).toBe(3)
    expect(m.get('c')).toBe(7)
  })

  it('finds coins no open purchase accounts for', () => {
    const rest = untracked([holding('a', 3, 1), holding('b', 4, 1), holding('c', 1, 1)], [P])
    expect(rest.map((h) => [h.mainnetMint, h.amount, h.amountRaw])).toEqual([
      ['a', 1, '1000000'],
      ['c', 1, '1000000'],
    ])
  })

  it('sorts open baskets first, newest first', () => {
    const old = { ...P, id: 'old', boughtAt: '2026-12-01T00:00:00.000Z' }
    const closed = {
      ...P,
      id: 'closed',
      boughtAt: '2026-12-12T00:00:00.000Z',
      cashedOut: { at: '', signature: 'x', usdcOut: 1 },
    }
    expect(sortPurchases([old, closed, P]).map((p) => p.id)).toEqual(['s1', 'old', 'closed'])
  })
})

describe('guardian', () => {
  it('warns about a coin that now fails a check, and a theme now Fading', () => {
    const w = guardianWarnings(
      [P],
      check({ themes: { ai: { id: 'ai', name: 'AI', trend: 'Fading', vsSolana7d: -0.021, buyable: true } } }),
    )
    expect(w.map((x) => x.text)).toEqual([
      'B no longer passes: pool too small. Consider leaving orbit.',
      'AI is now Fading (−2.1% vs Solana this week). Consider leaving orbit.',
    ])
    expect(w[0]!.detail).toBe('Pool is small.')
  })

  it('ignores pending and cashed-out baskets, and themes still fine', () => {
    expect(guardianWarnings([{ ...P, pending: true }], check())).toEqual([])
    expect(guardianWarnings([{ ...P, cashedOut: { at: '', signature: '', usdcOut: 0 } }], check())).toEqual([])
    expect(guardianWarnings([P], check()).length).toBe(1)
  })

  it('warns when a theme is no longer buyable', () => {
    const w = guardianWarnings(
      [P],
      check({ themes: { ai: { id: 'ai', name: 'AI', trend: null, vsSolana7d: null, buyable: false, note: 'Gone.' } } }),
    )
    expect(w.at(-1)).toMatchObject({ text: 'AI can no longer hold an orbit. Consider leaving orbit.', detail: 'Gone.' })
  })

  it('notifies only warnings not seen before', () => {
    const w = guardianWarnings([P], check())
    const first = newWarnings(w, [])
    expect(first.fresh).toHaveLength(1)
    expect(newWarnings(w, first.seen).fresh).toEqual([])
  })

  it('asks about open baskets and held coins', () => {
    expect(checkRequest([P], [holding('c', 1, 1)])).toEqual({ categoryIds: ['ai'], mints: ['a', 'b', 'c'] })
  })
})
