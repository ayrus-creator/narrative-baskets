import { describe, expect, it } from 'vitest'
import type { SwapBuild, SwapLeg } from '@/lib/api'
import {
  base64ToBytes,
  costPct,
  errorText,
  legResults,
  parseAmount,
  rejectionReasons,
  sameDeal,
  settled,
  solscanTx,
  timeAgo,
} from '@/lib/format'

const leg = (symbol: string, status: SwapLeg['status'], error?: string): SwapLeg => ({
  coinId: symbol.toLowerCase(),
  symbol,
  mint: `${symbol}mint`,
  weight: 0.25,
  usdIn: 1,
  inAmount: 1,
  expectedOut: 10,
  minimumOut: 9.9,
  priceImpact: 0.001,
  route: ['Whirlpool'],
  status,
  error,
})

describe('parseAmount', () => {
  it('accepts $1 to $1,000', () => {
    expect(parseAmount('5')).toEqual({ ok: true, value: 5 })
    expect(parseAmount('$ 12,5')).toEqual({ ok: true, value: 12.5 })
    expect(parseAmount('1000')).toEqual({ ok: true, value: 1000 })
  })
  it('rejects outside the range or non-numbers', () => {
    expect(parseAmount('0.5')).toEqual({ ok: false, error: 'Minimum $1' })
    expect(parseAmount('1000.01')).toEqual({ ok: false, error: 'Maximum $1,000' })
    expect(parseAmount('abc')).toEqual({ ok: false, error: 'Enter an amount in dollars' })
    expect(parseAmount('')).toEqual({ ok: false, error: 'Enter an amount in dollars' })
  })
})

describe('formatting', () => {
  it('shows costs floored at 0 with small values readable', () => {
    expect(costPct(0.0027)).toBe('0.27%')
    expect(costPct(-0.001)).toBe('under 0.01%')
    expect(costPct(0.00004)).toBe('under 0.01%')
    expect(costPct(null)).toBe('–')
  })
  it('timeAgo', () => {
    const now = Date.parse('2026-12-13T12:00:00Z')
    expect(timeAgo('2026-12-13T11:59:30Z', now)).toBe('just now')
    expect(timeAgo('2026-12-13T11:45:00Z', now)).toBe('15 min ago')
    expect(timeAgo('2026-12-13T09:00:00Z', now)).toBe('3 h ago')
  })
  it('links to Solscan', () => {
    expect(solscanTx('abc')).toBe('https://solscan.io/tx/abc')
  })
  it('decodes base64 transactions to bytes', () => {
    expect(Array.from(base64ToBytes('AQID/w=='))).toEqual([1, 2, 3, 255])
  })
  it('explains Jupiter slippage failures', () => {
    expect(errorText({ InstructionError: [3, { Custom: 6001 }] })).toMatch(/^Price moved more than 1%/)
    expect(errorText({ InstructionError: [3, { Custom: 60010 }] })).toMatch(/^The network rejected/)
  })
})

describe('rejectionReasons', () => {
  it('keeps only failed checks and the stage note', () => {
    const r = {
      checks: [
        { id: 'a', name: 'a', status: 'pass' as const },
        { id: 'b', name: 'b', status: 'fail' as const },
      ],
      plain: ['A is fine.', 'B is not.', 'Passed every check, but…'],
    }
    expect(rejectionReasons(r)).toEqual(['B is not.', 'Passed every check, but…'])
  })
})

describe('legResults', () => {
  it('pairs ready legs with signatures in order and marks failures', () => {
    const legs = [
      leg('WIF', 'ready'),
      leg('BONK', 'failed', 'NO_ROUTES_FOUND'),
      leg('POPCAT', 'ready'),
      leg('GOAT', 'ready'),
    ]
    const r = legResults(
      legs,
      ['s1', 's2', 's3'],
      [
        { signature: 's1', state: 'confirmed', err: null },
        { signature: 's2', state: 'failed', err: { InstructionError: [3, { Custom: 6001 }] } },
      ],
    )
    expect(r.map((x) => [x.leg.symbol, x.state])).toEqual([
      ['WIF', 'confirmed'],
      ['BONK', 'not_sent'],
      ['POPCAT', 'failed'],
      ['GOAT', 'pending'],
    ])
    expect(r[1]).toMatchObject({ reason: 'NO_ROUTES_FOUND' })
    expect(r[2]).toMatchObject({ signature: 's2', error: expect.stringMatching(/slippage/) })
    expect(r.map(settled)).toEqual([true, true, true, false])
  })
  it('flags a missing signature as not sent', () => {
    expect(legResults([leg('WIF', 'ready')], [], [])[0]).toMatchObject({
      state: 'not_sent',
      reason: 'the wallet did not return a signature',
    })
  })
})

describe('legResults while searching on-chain', () => {
  it('shows unfound swaps as searching (not settled), and send errors as not sent', () => {
    const legs = [leg('WIF', 'ready'), leg('BONK', 'ready'), leg('POPCAT', 'ready')]
    const r = legResults(legs, ['s1', '', ''], [], [undefined, undefined, 'expired'], true)
    expect(r.map((x) => x.state)).toEqual(['pending', 'searching', 'not_sent'])
    expect(r.map(settled)).toEqual([false, false, true])
  })
})

describe('sameDeal', () => {
  const build = (legs: SwapLeg[], amountUsd = 5) =>
    ({ legs, input: { asset: 'USDC', mint: 'm', amountUsd, amount: amountUsd, priceUsd: 1 } }) as unknown as SwapBuild
  const a = build([leg('WIF', 'ready'), leg('BONK', 'failed'), leg('POPCAT', 'ready')])

  it('goes straight to the wallet when the same coins are ready and minimums held within 1%', () => {
    const fresh = build([
      { ...leg('WIF', 'ready'), minimumOut: 9.81 },
      leg('BONK', 'failed'),
      { ...leg('POPCAT', 'ready'), minimumOut: 12 },
    ])
    expect(sameDeal(a, fresh)).toBe(true)
  })

  it('asks again when a minimum dropped more than 1%, the coins changed, or the amount changed', () => {
    expect(
      sameDeal(a, build([{ ...leg('WIF', 'ready'), minimumOut: 9.7 }, leg('BONK', 'failed'), leg('POPCAT', 'ready')])),
    ).toBe(false)
    expect(sameDeal(a, build([leg('WIF', 'ready'), leg('BONK', 'ready'), leg('POPCAT', 'ready')]))).toBe(false)
    expect(sameDeal(a, build([leg('WIF', 'ready'), leg('POPCAT', 'failed')]))).toBe(false)
    expect(sameDeal(a, build(a.legs, 6))).toBe(false)
  })
})

describe('plain words', () => {
  it('trend words, vs Solana, signed money', async () => {
    const { trendWord, vsSolana, signedUsd, signedPct } = await import('@/lib/format')
    expect(trendWord.HOT).toBe('Rising')
    expect(trendWord.WARM).toBe('Steady')
    expect(trendWord.COOLING).toBe('Fading')
    expect(vsSolana(-0.021)).toBe('−2.1% vs Solana this week')
    expect(vsSolana(0.05)).toBe('+5.0% vs Solana this week')
    expect(vsSolana(undefined)).toBeNull()
    expect(signedUsd(1.2)).toBe('+$1.20')
    expect(signedUsd(-0.47)).toBe('−$0.47')
    expect(signedPct(0.043)).toBe('+4.3%')
  })
})
