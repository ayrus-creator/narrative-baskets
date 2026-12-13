import { describe, expect, it } from 'vitest'
import type { SwapLeg } from '@/lib/api'
import {
  base64ToBytes,
  costPct,
  errorText,
  legResults,
  parseAmount,
  rejectionReasons,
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
    expect(costPct(-0.001)).toBe('0%')
    expect(costPct(0.00004)).toBe('<0.01%')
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
    expect(errorText({ InstructionError: [3, { Custom: 60010 }] })).toMatch(/^Failed on-chain/)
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
