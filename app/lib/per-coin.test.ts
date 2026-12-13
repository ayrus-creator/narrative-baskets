import { describe, expect, it } from 'vitest'
import { ApiError, SwapBuild, SwapLeg } from '@/lib/api'
import { SendOutcome, WalletTimeoutError } from '@/lib/mwa'
import { BUY_MODE_KEY, buyPerCoin, CoinStep, isExpiry, loadBuyMode, saveBuyMode } from '@/lib/per-coin'

const leg = (symbol: string, status: SwapLeg['status'] = 'ready', minimumOut = 10): SwapLeg => ({
  coinId: symbol.toLowerCase(),
  symbol,
  mint: `${symbol}mint`,
  weight: 0.25,
  usdIn: 1,
  inAmount: 1,
  expectedOut: 11,
  minimumOut,
  priceImpact: 0.001,
  route: ['Whirlpool'],
  status,
  ...(status === 'ready' ? { transaction: 'AA==' } : { error: 'NO_ROUTES_FOUND' }),
})

const previewed = (): SwapBuild =>
  ({
    categoryId: 'ai',
    builtAt: new Date().toISOString(),
    userPublicKey: 'User1111111111111111111111111111111111111111',
    input: { asset: 'USDC', mint: 'EPjF', amountUsd: 4, amount: 4, priceUsd: 1 },
    slippageBps: 100,
    legs: [leg('NOS'), leg('BONK', 'failed'), leg('WIF'), leg('POPCAT')],
    transactions: ['AA==', 'AA==', 'AA=='],
    totals: { readyLegs: 3, failedLegs: 1, usdIn: 3, networkFeeSol: 0, accountRentSol: 0, solNeeded: 0 },
    balances: { sol: 1, input: 10 },
    warnings: [],
    lastValidBlockHeight: 100,
  }) as SwapBuild

/** A fresh single-coin build: its transaction is one byte, the coin's index + 1. */
function freshBuild(coinId: string, o: { minimumOut?: number; height?: number } = {}): SwapBuild {
  const b = previewed()
  const i = b.legs.findIndex((l) => l.coinId === coinId)
  const l = { ...b.legs[i]!, minimumOut: o.minimumOut ?? 10, expectedOut: 12 }
  return {
    ...b,
    legs: [l],
    transactions: [Buffer.from([i + 1]).toString('base64')],
    lastValidBlockHeight: o.height ?? 200 + i,
  }
}

function run(o: {
  build?: (coinId: string) => Promise<SwapBuild>
  sign?: (tx: Uint8Array, n: number) => Promise<SendOutcome[]>
}) {
  const built: string[] = []
  const signed: number[] = []
  const progress: CoinStep[][] = []
  let n = 0
  const p = buyPerCoin(previewed(), {
    build: async ([id]) => {
      built.push(id!)
      return o.build ? o.build(id!) : freshBuild(id!)
    },
    signAndSend: async ([tx]) => {
      signed.push(tx![0]!)
      const outcomes = o.sign ? await o.sign(tx!, n++) : [{ signature: `sig-${tx![0]}` }]
      return { outcomes, transactions: [tx!] }
    },
    onStep: (s) => progress.push(s),
  })
  return { p, built, signed, progress }
}

describe('buyPerCoin', () => {
  it('rebuilds and signs each ready coin with its own wallet request, in order', async () => {
    const t = run({})
    const r = await t.p
    expect(t.built).toEqual(['nos', 'wif', 'popcat'])
    // Each coin's FRESH transaction went to the wallet, one request each.
    expect(t.signed).toEqual([1, 3, 4])
    expect(r.signatures).toEqual(['sig-1', 'sig-3', 'sig-4'])
    expect(r.build.transactions).toHaveLength(3)
    expect(r.build.legs.map((l) => [l.symbol, l.status])).toEqual([
      ['NOS', 'ready'],
      ['BONK', 'failed'],
      ['WIF', 'ready'],
      ['POPCAT', 'ready'],
    ])
    expect(r.build.legs[0]!.expectedOut).toBe(12)
    expect(r.timedOut).toBe(false)
    expect(r.steps.map((s) => s.state)).toEqual(['sent', 'sent', 'sent'])
  })

  it('reports progress: building, then signing, then sent, coin by coin', async () => {
    const t = run({})
    await t.p
    const states = t.progress.map((s) => s.map((x) => x.state).join(','))
    expect(states.slice(0, 4)).toEqual([
      'building,waiting,waiting',
      'signing,waiting,waiting',
      'sent,waiting,waiting',
      'sent,building,waiting',
    ])
  })

  it('skips a coin that cannot be built or whose price moved, and goes on', async () => {
    const t = run({
      build: async (id) => {
        if (id === 'nos') {
          throw new ApiError(422, 'None of the swaps could be prepared', {
            legs: [{ ...leg('NOS', 'failed'), error: 'simulation failed: slippage' }],
          })
        }
        if (id === 'wif') return freshBuild(id, { minimumOut: 9.8 })
        return freshBuild(id)
      },
    })
    const r = await t.p
    expect(r.steps.map((s) => [s.state, s.error])).toEqual([
      ['failed', 'simulation failed: slippage'],
      ['failed', 'the price moved more than 1% since your preview, so it was not bought'],
      ['sent', undefined],
    ])
    expect(t.signed).toEqual([4])
    expect(r.build.legs.map((l) => l.status)).toEqual(['failed', 'failed', 'failed', 'ready'])
    expect(r.signatures).toEqual(['sig-4'])
  })

  it('goes on after the user declines one coin', async () => {
    const t = run({
      sign: async (tx, n) => {
        if (n === 0) throw Object.assign(new Error('User declined'), { code: -3 })
        return [{ signature: `sig-${tx[0]}` }]
      },
    })
    const r = await t.p
    expect(r.steps.map((s) => s.state)).toEqual(['failed', 'sent', 'sent'])
    expect(r.signatures).toEqual(['', 'sig-3', 'sig-4'])
    expect(r.sendErrors[0]).toMatch(/didn't sign/)
  })

  it('stops after a wallet timeout: that coin is looked up on-chain, the rest can be retried', async () => {
    const t = run({
      sign: async (tx, n) => {
        // The wallet got WIF with a fresh blockhash written in (here: bytes [99]), valid to block 999.
        if (n === 1) throw new WalletTimeoutError([{}], [new Uint8Array([99])], 999)
        return [{ signature: `sig-${tx[0]}` }]
      },
    })
    const r = await t.p
    expect(r.timedOut).toBe(true)
    expect(r.steps.map((s) => s.state)).toEqual(['sent', 'timeout', 'skipped'])
    expect(r.steps[2]!.error).toBe('not tried: your wallet timed out on WIF')
    expect(t.built).toEqual(['nos', 'wif'])
    // The timed-out coin has no signature and no error (still searching); the skipped one isn't a ready leg.
    expect(r.signatures).toEqual(['sig-1', ''])
    expect(r.sendErrors).toEqual([undefined, undefined])
    expect(r.build.legs[3]).toMatchObject({ status: 'failed', error: 'not tried: your wallet timed out on WIF' })
    // Look on-chain for WIF exactly as the wallet got it, until ITS fresh blockhash expires.
    expect(r.build.transactions[1]).toBe(Buffer.from([99]).toString('base64'))
    expect(r.build.lastValidBlockHeight).toBe(999)
  })

  it('stops when the wallet session breaks', async () => {
    const t = run({
      sign: async () => {
        throw Object.assign(new Error('closed'), { code: 'ERROR_SESSION_CLOSED' })
      },
    })
    const r = await t.p
    expect(r.steps.map((s) => s.state)).toEqual(['failed', 'skipped', 'skipped'])
    expect(t.signed).toHaveLength(1)
  })
})

describe('buy mode preference', () => {
  const store = () => {
    const m = new Map<string, string>()
    return {
      m,
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => void m.set(k, v),
      removeItem: async (k: string) => void m.delete(k),
    }
  }

  it('defaults to one approval for the whole basket, and remembers per-coin mode', async () => {
    const s = store()
    expect(await loadBuyMode(s)).toEqual({ perCoin: false })
    await saveBuyMode(s, { perCoin: true, auto: true })
    expect(await loadBuyMode(s)).toEqual({ perCoin: true, auto: true })
    s.m.set(BUY_MODE_KEY, 'not json')
    expect(await loadBuyMode(s)).toEqual({ perCoin: false })
  })

  it('recognizes expiry errors', () => {
    expect(isExpiry("your wallet didn't send it before it expired")).toBe(true)
    expect(isExpiry('the network refused it: Blockhash not found')).toBe(true)
    expect(isExpiry('the network refused it: insufficient funds')).toBe(false)
    expect(isExpiry(undefined)).toBe(false)
  })
})
