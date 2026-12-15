import { describe, expect, it, vi } from 'vitest'
import type { DemoBuild, DemoCheck, DemoHolding } from '@/lib/api'
import {
  checkRequest,
  guardianWarnings,
  LeaveChain,
  markLeft,
  newWarnings,
  openPurchases,
  priceMap,
  purchaseFromBuild,
  type Purchase,
  reconcile,
  settleLeaves,
  sortPurchases,
  untracked,
  valuePurchase,
} from '@/lib/purchases'
import { bookSummary } from '@/lib/summary'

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

describe('leaving an orbit: the book', () => {
  const T0 = Date.parse('2026-12-10T00:00:00.000Z')
  const read = (holdings: DemoHolding[], readAt = T0 + 10 * 60_000, knownMints?: string[]) => ({
    holdings,
    readAt,
    knownMints,
  })

  it('reconciles an orbit whose coins are all gone: closed (not an error), return unknown', () => {
    const r = reconcile([P], read([holding('c', 1, 1)]), T0 + 11 * 60_000)
    expect(r.closed).toEqual(['s1'])
    expect(r.list[0]!.cashedOut).toEqual({ at: new Date(T0 + 11 * 60_000).toISOString(), usdcOut: null, auto: true })
    expect(openPurchases(r.list)).toEqual([])
  })

  it('keeps an orbit open while any coin is still held (dust aside)', () => {
    expect(reconcile([P], read([holding('a', 0.01, 1)])).closed).toEqual(['s1']) // 0.5% of 2 A is dust...
    expect(reconcile([P], read([holding('a', 0.5, 1)])).closed).toEqual([]) // ...but 25% is not.
    expect(reconcile([P], read([holding('a', 0.5, 1)])).list[0]).toBe(P)
  })

  it('never closes on a balance read from before the buy confirmed, or a pending buy', () => {
    expect(reconcile([P], read([], T0 + 30_000)).closed).toEqual([])
    const confirmedLate = { ...P, confirmedAt: new Date(T0 + 20 * 60_000).toISOString() }
    expect(reconcile([confirmedLate], read([])).closed).toEqual([])
    expect(reconcile([{ ...P, pending: true }], read([])).closed).toEqual([])
  })

  it("doesn't take a coin the server can't look up as sold", () => {
    expect(reconcile([P], read([], undefined, ['a'])).closed).toEqual([])
    expect(reconcile([P], read([], undefined, ['a', 'b'])).closed).toEqual(['s1'])
  })

  it('uses the recorded leave for what it returned', () => {
    const p = { ...P, leaving: { at: '', transaction: 'tx', usdcOut: 9.5, signature: 'out1' } }
    expect(reconcile([p], read([])).list[0]!.cashedOut).toMatchObject({ signature: 'out1', usdcOut: 9.5 })
    expect(reconcile([p], read([])).list[0]!.leaving).toBeUndefined()
  })

  it('never counts a closed orbit in the totals (no double counting with the USDC it returned)', () => {
    const r = reconcile([P, { ...P, id: 's2', coins: [P.coins[0]!] }], read([holding('a', 2, 3)]))
    // s1 still holds A (shared with s2) so both stay open; with A gone too, both close.
    expect(openPurchases(r.list).map((p) => p.id)).toEqual(['s1', 's2'])
    const gone = reconcile([P], read([]))
    const s = bookSummary(
      gone.list,
      new Map([
        ['a', 3],
        ['b', 1.5],
      ]),
      new Map(),
    )
    expect(s.baskets).toBe(0)
    expect(s.valueUsd).toBe(0)
    expect(markLeft([P], 's1', { at: 'x', usdcOut: 12 })[0]!.cashedOut).toEqual({ at: 'x', usdcOut: 12 })
    // The first record wins.
    const twice = markLeft(markLeft([P], 's1', { at: 'x', usdcOut: 12 }), 's1', { at: 'y', usdcOut: null })
    expect(twice[0]!.cashedOut).toEqual({ at: 'x', usdcOut: 12 })
  })
})

describe('leaving an orbit: settling a leave in flight', () => {
  const NOW = Date.parse('2026-12-10T01:00:00.000Z')
  const at = new Date(NOW - 10_000).toISOString()
  const chain = (over: Partial<LeaveChain> = {}): LeaveChain => ({
    status: vi.fn(async (sigs: string[]) => sigs.map(() => ({ state: 'confirmed' }))),
    findSent: vi.fn(async (txs: string[]) => txs.map(() => undefined)),
    blockHeight: vi.fn(async () => 50),
    ...over,
  })

  it('sell confirmed after the app resumes: the signature closes the orbit with what it returned', async () => {
    const p = { ...P, leaving: { at, transaction: 'tx', usdcOut: 11.2, signature: 'out1', lastValidBlockHeight: 99 } }
    const c = chain()
    const r = await settleLeaves([p], c, NOW)
    expect(c.status).toHaveBeenCalledWith(['out1'])
    expect(r.changed).toBe(true)
    expect(r.list[0]!.cashedOut).toEqual({ at: new Date(NOW).toISOString(), signature: 'out1', usdcOut: 11.2 })
    expect(r.list[0]!.leaving).toBeUndefined()
  })

  it('finds a leave the wallet never answered for by its built transaction, then confirms it', async () => {
    const p = { ...P, leaving: { at, transaction: 'tx', usdcOut: 3, lastValidBlockHeight: 99 } }
    const c = chain({ findSent: vi.fn(async () => ['found1']) })
    const r = await settleLeaves([p], c, NOW)
    expect(c.findSent).toHaveBeenCalledWith(['tx'])
    expect(r.list[0]!.cashedOut).toMatchObject({ signature: 'found1', usdcOut: 3 })
  })

  it('keeps looking while pending; drops the leave when it failed or expired unfound', async () => {
    const signed = { ...P, leaving: { at, transaction: 'tx', usdcOut: 3, signature: 'out1' } }
    const pending = await settleLeaves([signed], chain({ status: async () => [{ state: 'pending' }] }), NOW)
    expect(pending.changed).toBe(false)
    const failed = await settleLeaves([signed], chain({ status: async () => [{ state: 'failed' }] }), NOW)
    expect(failed.list[0]!.leaving).toBeUndefined()
    expect(failed.list[0]!.cashedOut).toBeUndefined()

    const lost = { ...P, leaving: { at, transaction: 'tx', usdcOut: 3, lastValidBlockHeight: 40 } }
    const expired = await settleLeaves([lost], chain(), NOW) // height 50 > 40
    expect(expired.list[0]!.leaving).toBeUndefined()
    const fresh = { ...P, leaving: { at, transaction: 'tx', usdcOut: 3, lastValidBlockHeight: 60 } }
    expect((await settleLeaves([fresh], chain(), NOW)).changed).toBe(false)
  })

  it('does nothing (and calls nothing) without a leave in flight', async () => {
    const c = chain()
    expect(await settleLeaves([P], c, NOW)).toEqual({ list: [P], changed: false })
    expect(c.status).not.toHaveBeenCalled()
  })
})
