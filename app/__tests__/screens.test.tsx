import AsyncStorage from '@react-native-async-storage/async-storage'
import { getCompiledTransactionMessageDecoder, getTransactionDecoder } from '@solana/kit'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Linking } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// --- mocks: router, wallet ---
const push = vi.fn()
vi.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => push(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'meme-token' }),
}))

type Signed = {
  outcomes: { signature?: string; error?: string }[]
  transactions: Uint8Array[]
  lastValidBlockHeight?: number
}
/** A signing result: outcomes, and the transactions as the wallet got them. */
const signed = (outcomes: Signed['outcomes'], transactions: Uint8Array[] = []): Signed => ({ outcomes, transactions })

const wallet = {
  account: { address: 'User1111111111111111111111111111111111111111', label: 'test' } as
    { address: string; label: string } | undefined,
  connect: vi.fn(),
  disconnect: vi.fn(),
  signAndSendSerialized: vi.fn(async (txs: Uint8Array[]): Promise<Signed> =>
    signed(
      txs.map((_, i) => ({ signature: `sig${i + 1}` })),
      txs,
    ),
  ),
  walletName: 'Phantom' as string | undefined,
  findSent: vi.fn(async (txs: Uint8Array[], _cache: Map<string, Uint8Array | null>) =>
    txs.map((): string | undefined => undefined),
  ),
  blockHeight: vi.fn(async () => 0),
  latestBlockhash: vi.fn(async () => ({
    blockhash: 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi',
    lastValidBlockHeight: 1_000,
  })),
}
vi.mock('@/components/wallet-provider', () => ({ useWallet: () => wallet }))
// These screens are the mainnet (Real mode) flows; Demo mode is covered in demo-screens.test.tsx.
vi.mock('@/components/mode-provider', () => ({
  useMode: () => ({ mode: 'real', isDemo: false, cluster: {}, setMode: () => {} }),
}))

import HomeScreen from '@/app/(tabs)/index'
import BuyScreen from '@/app/buy/[id]'
import { WalletTimeoutError } from '@/lib/mwa'
import { mwaLog } from '@/lib/smoke-test'
import BasketScreen from '@/app/basket/[id]'
import DebugScreen from '@/app/debug'
import RejectedScreen from '@/app/rejected/[id]'
import ExploreScreen from '@/app/(tabs)/explore'
import { GlassTabBar } from '@/components/tab-bar'
import * as Haptics from 'expo-haptics'

function withQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
}

type Handler = (url: string, init?: RequestInit) => unknown
function stubFetch(routes: Record<string, Handler>) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const path = new URL(url).pathname
    const h = routes[path]
    if (!h) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    const body = h(url, init)
    return new Response(JSON.stringify(body), { status: 200 })
  })
  return calls
}

const now = new Date().toISOString()
const NARRATIVES = {
  updatedAt: now,
  universeUpdatedAt: now,
  basketUsd: 100,
  narratives: [
    {
      id: 'meme-token',
      name: 'Meme',
      flag: 'basketable',
      solanaTokenCount: 99,
      heat: { label: 'COOLING', score: 0.2, relativeStrength: -0.021 },
      gates: { passed: 20, failed: 79, topFailureReasons: [] },
      basket: {
        tokens: [
          { coinId: 'dogwifcoin', symbol: 'WIF', weight: 0.5 },
          { coinId: 'bonk', symbol: 'BONK', weight: 0.5 },
        ],
      },
      riskometer: { level: 'HIGH', basketVolatility: 1.02 },
      basketExitCost: 0.0039,
    },
  ],
  watchlist: [
    {
      id: 'cat-themed-coins',
      name: 'Cat-Themed',
      flag: 'watchlist',
      solanaTokenCount: 40,
      heat: { label: 'WARM', score: 0.45 },
      gates: {
        passed: 3,
        failed: 37,
        topFailureReasons: [
          { check: 'volume_24h', name: 'v', count: 20, plain: '20 coins trade too little each day.' },
        ],
      },
      passingTokens: ['POPCAT', 'MEW', 'MANEKI'],
      needed: 4,
    },
  ],
}

const ready = (symbol: string, i: number) => ({
  coinId: symbol.toLowerCase(),
  symbol,
  mint: `${symbol}mint`,
  weight: 0.5,
  usdIn: 2.5,
  inAmount: 2.5,
  expectedOut: 100 + i,
  minimumOut: 99,
  priceImpact: 0.0012,
  route: ['Whirlpool'],
  status: 'ready',
  transaction: Buffer.from([i, 1, 2, 3]).toString('base64'),
})

function swapBuild() {
  return {
    categoryId: 'meme-token',
    builtAt: new Date().toISOString(),
    userPublicKey: wallet.account!.address,
    input: { asset: 'USDC', mint: 'EPjF', amountUsd: 7.5, amount: 7.5, priceUsd: 1 },
    slippageBps: 100,
    legs: [
      ready('WIF', 1),
      {
        ...ready('BONK', 2),
        status: 'failed',
        transaction: undefined,
        error: 'Jupiter could not build this swap: NO_ROUTES_FOUND',
      },
      ready('POPCAT', 3),
    ],
    transactions: [Buffer.from([1, 1, 2, 3]).toString('base64'), Buffer.from([3, 1, 2, 3]).toString('base64')],
    totals: {
      readyLegs: 2,
      failedLegs: 1,
      usdIn: 5,
      networkFeeSol: 0.00001,
      accountRentSol: 0.002,
      solNeeded: 0.00201,
    },
    balances: { sol: 1, input: 100 },
    warnings: [
      '1 of 3 coins could not be prepared (BONK); you would buy only the others, so the basket’s weights would be off.',
    ],
  }
}

beforeEach(async () => {
  await AsyncStorage.clear()
  push.mockReset()
  wallet.signAndSendSerialized.mockClear()
  wallet.findSent.mockClear()
  wallet.blockHeight.mockClear()
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
})

describe('Home', () => {
  it('lists buyable themes and the watchlist with reasons', async () => {
    stubFetch({ '/narratives': () => NARRATIVES })
    const s = await render(withQuery(<HomeScreen />))
    await waitFor(() => expect(s.getByText('Meme')).toBeTruthy())
    expect(s.getAllByText('Fading').length).toBeGreaterThan(0)
    expect(s.queryByText('COOLING')).toBeNull()
    expect(s.getByText('2 moons')).toBeTruthy()
    // The basket's coins as a chrome coin stack.
    expect(s.getByLabelText('Meme: 2 moons, WIF, BONK')).toBeTruthy()
    expect(s.getByText('High risk')).toBeTruthy()
    expect(s.getByText('Cat-Themed')).toBeTruthy()
    expect(s.getByText('Forming planets')).toBeTruthy()
    expect(s.getAllByText('Forming').length).toBeGreaterThan(0)
    expect(s.getByText(/an orbit needs 4\. Not open for launch yet\./)).toBeTruthy()
    expect(s.getByText('2 themes · 1 ready to launch')).toBeTruthy()
    expect(s.getByText('• 20 coins trade too little each day.')).toBeTruthy()
    await fireEvent.press(s.getByText('Meme'))
    expect(push).toHaveBeenCalledWith({ pathname: '/basket/[id]', params: { id: 'meme-token', name: 'Meme' } })
    await fireEvent.press(s.getByText('Cat-Themed'))
    expect(push).toHaveBeenCalledWith({
      pathname: '/watchlist/[id]',
      params: { id: 'cat-themed-coins', name: 'Cat-Themed' },
    })
    // No visible debug link: it opens on a long press of the title.
    expect(s.queryByText(/Wallet test/)).toBeNull()
    await fireEvent(s.getByText('Orbit'), 'longPress')
    expect(push).toHaveBeenCalledWith('/debug')
  })

  it('explains the trend behind the (i)', async () => {
    stubFetch({ '/narratives': () => NARRATIVES })
    const s = await render(withQuery(<HomeScreen />))
    await waitFor(() => expect(s.getByText('Meme')).toBeTruthy())
    expect(s.getByText('−2.1% vs Solana this week')).toBeTruthy()
    expect(s.queryByText(/compared with the Solana market/)).toBeNull()
    await fireEvent.press(s.getAllByLabelText('What does this mean?')[0]!)
    expect(s.getByText(/compared with the Solana market/)).toBeTruthy()
  })

  it('shows the server error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Network request failed')
    })
    const s = await render(withQuery(<HomeScreen />))
    await waitFor(() => expect(s.getByText(/Can't reach the server/)).toBeTruthy())
  })
})

describe('Basket factsheet', () => {
  it('shows coins with plain reasons and sell cost, and a collapsible rejected list', async () => {
    stubFetch({
      '/baskets/meme-token': () => ({
        updatedAt: now,
        category: { id: 'meme-token', name: 'Meme' },
        status: 'ok',
        basketUsd: 100,
        heat: { label: 'COOLING', score: 0.2, temperature: 20 },
        staying: { kind: 'wave', label: 'Mid wave · usually weeks' },
        riskometer: { level: 'HIGH', basketVolatility: 1.02, reasons: ['orbit volatility 102% annualized'] },
        exitCost: { basketExitCost: 0.0039, weightedPriceImpact: 0.0027 },
        tokens: [
          {
            coinId: 'dogwifcoin',
            symbol: 'WIF',
            name: 'dogwifhat',
            mint: 'm',
            weight: 0.207,
            authority: { label: 'revoked' },
            checks: [],
            plain: ['Nobody can create new coins or freeze wallets (revoked).', 'Top 10 holders own 35% (under 50%).'],
            exit: { passed: true, quote: { usdIn: 20, usdOut: 19.9, priceImpact: 0.0027, exitCost: 0.005, route: [] } },
          },
        ],
        rejected: [
          {
            coinId: 'melania',
            symbol: 'MELANIA',
            name: 'Melania',
            stage: 'safety',
            reasons: [],
            checks: [{ id: 'holders', name: 'h', status: 'fail' }],
            plain: ['Top 10 holders own 80% (50% or more).'],
          },
        ],
      }),
    })
    const s = await render(withQuery(<BasketScreen />))
    await waitFor(() => expect(s.getByText('20.7% ›')).toBeTruthy())
    // Staying power: a chip with its caveat, never part of the body.
    expect(s.getByText('Mid wave · usually weeks')).toBeTruthy()
    expect(s.getByText('Based on size and past swings, not a promise.')).toBeTruthy()
    // The coins orbit the planet; tapping one holds the orbit and opens why it's in, with its weight.
    // The system mounts once the screen has slid in.
    await waitFor(() => expect(s.getByTestId('orbit-system')).toBeTruthy())
    await fireEvent(s.getByTestId('orbit-system'), 'layout', { nativeEvent: { layout: { width: 340, height: 180 } } })
    expect(s.getByText('Tap a moon to see why it’s in.')).toBeTruthy()
    await fireEvent.press(s.getByLabelText("WIF moon: why it's in"))
    const card = s.getByTestId('moon-reason')
    expect(within(card).getByText('20.7% of the orbit')).toBeTruthy()
    expect(within(card).getByText('• Top 10 holders own 35% (under 50%).')).toBeTruthy()
    await fireEvent.press(within(card).getByLabelText('Close'))
    expect(s.queryByTestId('moon-reason')).toBeNull()
    // The basket-vs-SOL chart card is there (its data isn't stubbed: a plain-English empty state).
    expect(s.getByText('This orbit vs SOL')).toBeTruthy()
    await waitFor(() => expect(s.getByText(/couldn't load this chart/)).toBeTruthy())
    // Tapping a coin opens its price chart.
    await fireEvent.press(s.getByText('20.7% ›'))
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/coin/[id]' }))
    expect(s.getByText('• Top 10 holders own 35% (under 50%).')).toBeTruthy()
    expect(s.getByText('Cost to leave orbit now: 0.27%')).toBeTruthy()
    expect(s.getByText(/Cost to leave orbit now: 0.39%/)).toBeTruthy()
    expect(s.queryByText('MELANIA')).toBeNull()
    await fireEvent.press(s.getByText('See why 1 coin couldn’t hold orbit ›'))
    expect(push).toHaveBeenCalledWith({ pathname: '/rejected/[id]', params: { id: 'meme-token' } })
    await fireEvent.press(s.getByText('Launch into orbit'))
    expect(push).toHaveBeenCalledWith({ pathname: '/buy/[id]', params: { id: 'meme-token' } })
    await cleanup()
    // The "coins left out" screen lists every rejected coin with its plain reasons.
    const r = await render(withQuery(<RejectedScreen />))
    await waitFor(() => expect(r.getByText(/^MELANIA/)).toBeTruthy())
    expect(r.getByText('• Top 10 holders own 80% (50% or more).')).toBeTruthy()
  })
})

describe('Theme news', () => {
  const basket = () => ({
    updatedAt: now,
    category: { id: 'meme-token', name: 'Meme' },
    status: 'ok',
    basketUsd: 100,
    heat: { label: 'HOT', score: 0.8, temperature: 80 },
    tokens: [],
    rejected: [],
  })
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

  it('lists the latest headlines (title, source, time ago) that open the original, and a story chip on the star', async () => {
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    stubFetch({
      '/baskets/meme-token': basket,
      '/news/meme-token': () => ({
        categoryId: 'meme-token',
        weekCount: 12,
        available: true,
        items: [
          {
            title: 'WIF rallies',
            url: 'https://news.example/wif',
            source: 'AMBCrypto',
            postedAt: hoursAgo(3),
            image: null,
            coinIds: ['dogwifcoin'],
          },
          {
            title: 'BONK burns',
            url: 'https://news.example/bonk',
            source: 'TechFlow',
            postedAt: hoursAgo(50),
            image: null,
            coinIds: ['bonk'],
          },
        ],
      }),
    })
    const s = await render(withQuery(<BasketScreen />))
    await waitFor(() => expect(s.getByText('In the news')).toBeTruthy())
    expect(s.getByText('12 stories this week')).toBeTruthy()
    expect(s.getByText('WIF rallies')).toBeTruthy()
    expect(s.getByText('AMBCrypto · 3 h ago ›')).toBeTruthy()
    expect(s.getByText('TechFlow · 2 d ago ›')).toBeTruthy()
    await fireEvent.press(s.getByText('BONK burns'))
    expect(open).toHaveBeenCalledWith('https://news.example/bonk')
  })

  it('hides the section and the chip entirely when the server has no news access', async () => {
    stubFetch({
      '/baskets/meme-token': basket,
      '/news/meme-token': () => ({ categoryId: 'meme-token', weekCount: 0, items: [], available: false }),
    })
    const s = await render(withQuery(<BasketScreen />))
    await waitFor(() => expect(s.getByText('Launch into orbit')).toBeTruthy())
    await act(async () => {})
    expect(s.queryByText('In the news')).toBeNull()
    expect(s.queryByTestId('news-chip')).toBeNull()
  })
})

describe('Buy', () => {
  it('shows the warning, previews, signs ALL swaps in one wallet request, and shows each result', async () => {
    let statusCalls = 0
    const calls = stubFetch({
      '/swap/build': () => swapBuild(),
      '/swap/status': () => {
        statusCalls++
        return {
          statuses: [
            { signature: 'sig1', state: 'confirmed', err: null },
            { signature: 'sig2', state: 'failed', err: { InstructionError: [3, { Custom: 6001 }] } },
          ],
        }
      },
    })
    const s = await render(withQuery(<BuyScreen />))
    expect(s.getByText(/Real money, use small amounts/)).toBeTruthy()

    await fireEvent.changeText(s.getByLabelText('Amount in US dollars'), '7.5')
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText(/You pay 7.5 USDC/)).toBeTruthy())
    const buildCall = calls.find((c) => c.url.endsWith('/swap/build'))!
    expect(JSON.parse(String(buildCall.init?.body))).toMatchObject({
      amountUsd: 7.5,
      categoryId: 'meme-token',
      userPublicKey: wallet.account!.address,
    })
    expect(s.getByText(/Left out: Jupiter could not build this swap/)).toBeTruthy()
    expect(s.getByText(/1 of 3 coins could not be prepared/)).toBeTruthy()

    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(1))
    const sent = wallet.signAndSendSerialized.mock.calls[0]![0]
    expect(sent.map((b) => Array.from(b))).toEqual([
      [1, 1, 2, 3],
      [3, 1, 2, 3],
    ])

    await waitFor(() => expect(statusCalls).toBeGreaterThan(0), { timeout: 5000 })
    await waitFor(() => expect(s.getByText(/1 of 3 swaps confirmed, 2 failed/)).toBeTruthy())
    expect(s.getByText('✓ Confirmed')).toBeTruthy()
    expect(s.getByText('✗ Failed')).toBeTruthy()
    expect(s.getByText('✗ Not sent')).toBeTruthy()
    expect(s.getByText(/Price moved more than 1%/)).toBeTruthy()
    expect(s.getAllByText('View on Solscan ›')).toHaveLength(2)
  })

  it('shows a swap the network refused as not sent, and polls only the sent ones', async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () =>
      signed([{ signature: 'sig1' }, { error: 'the network refused it: blockhash not found' }]),
    )
    const polled: string[][] = []
    stubFetch({
      '/swap/build': () => swapBuild(),
      '/swap/status': (_u, init) => {
        polled.push(JSON.parse(String(init?.body)).signatures)
        return { statuses: [{ signature: 'sig1', state: 'confirmed', err: null }] }
      },
    })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(s.getByText(/blockhash not found/)).toBeTruthy())
    await waitFor(() => expect(polled.length).toBeGreaterThan(0), { timeout: 5000 })
    expect(polled[0]).toEqual(['sig1'])
    await waitFor(() => expect(s.getByText('✓ Confirmed')).toBeTruthy())
  })

  it("shows the wallet's error and keeps the preview", async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () => {
      throw Object.assign(new Error('User declined'), { code: -3 })
    })
    stubFetch({ '/swap/build': () => swapBuild() })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(s.getByText(/You declined in the wallet/)).toBeTruthy())
    expect(s.queryByText(/User declined/)).toBeNull()
    await fireEvent.press(s.getByText('Show details'))
    expect(s.getByText(/User declined/)).toBeTruthy()
    expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy()
  })

  it('rebuilds right before opening the wallet and signs the fresh transactions', async () => {
    let builds = 0
    stubFetch({
      '/swap/build': () => {
        builds++
        const b = swapBuild()
        return builds === 1 ? b : { ...b, transactions: [Buffer.from([7, 7]).toString('base64'), b.transactions[1]] }
      },
    })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(1))
    expect(builds).toBe(2)
    expect(Array.from(wallet.signAndSendSerialized.mock.calls[0]![0][0]!)).toEqual([7, 7])
  })

  it('shows the fresh quote again instead of signing when prices moved', async () => {
    let builds = 0
    stubFetch({
      '/swap/build': () => {
        builds++
        const b = swapBuild()
        return builds === 1 ? b : { ...b, legs: b.legs.map((l) => ({ ...l, minimumOut: 90 })) }
      },
    })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(s.getByText(/Prices moved since your preview/)).toBeTruthy())
    expect(wallet.signAndSendSerialized).not.toHaveBeenCalled()
  })

  it('tells the user the wallet is checking the swaps while it waits', async () => {
    let finish: (v: Signed) => void = () => {}
    wallet.signAndSendSerialized.mockImplementationOnce(() => new Promise((r) => (finish = r)))
    stubFetch({ '/swap/build': () => swapBuild(), '/swap/status': () => ({ statuses: [] }) })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    // The press resolves only when the wallet answers, so don't await it yet.
    const pressed = fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() =>
      expect(s.getByText(/Phantom is checking your swaps. Approve them as soon as they show/)).toBeTruthy(),
    )
    await act(async () => finish(signed([{ signature: 'sig1' }, { signature: 'sig2' }])))
    await pressed
    await waitFor(() => expect(s.queryByText(/is checking your swaps/)).toBeNull())
  })

  it('after a wallet timeout, never asks again: finds the sent swaps on-chain, the rest expire', async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () => {
      throw new WalletTimeoutError([{}, {}])
    })
    wallet.findSent.mockImplementation(async (txs) => txs.map((_, i) => (i === 0 ? 'sigA' : undefined)))
    wallet.blockHeight.mockImplementation(async () => 1_000)
    const polled: string[][] = []
    stubFetch({
      '/swap/build': () => ({ ...swapBuild(), lastValidBlockHeight: 999 }),
      '/swap/status': (_u, init) => {
        polled.push(JSON.parse(String(init?.body)).signatures)
        return { statuses: [{ signature: 'sigA', state: 'confirmed', err: null }] }
      },
    })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(s.getByText(/looking for them on-chain/)).toBeTruthy())
    await waitFor(() => expect(s.getByText(/didn't send it before it expired/)).toBeTruthy(), { timeout: 5000 })
    expect(s.getByText('✓ Confirmed')).toBeTruthy()
    expect(polled[0]).toEqual(['sigA'])
    expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(1)
    wallet.findSent.mockReset()
    wallet.blockHeight.mockReset()
  })

  it('per-coin mode (toggle): one wallet request per coin, each rebuilt fresh, with progress', async () => {
    const bodies: { coinIds?: string[] }[] = []
    stubFetch({
      '/swap/build': (_u, init) => {
        const body = JSON.parse(String(init?.body))
        bodies.push(body)
        const b = swapBuild()
        if (!body.coinIds) return b
        const i = b.legs.findIndex((l) => l.coinId === body.coinIds[0])
        return { ...b, legs: [b.legs[i]], transactions: [Buffer.from([40 + i]).toString('base64')] }
      },
      '/swap/status': () => ({ statuses: [] }),
    })
    let release: () => void = () => {}
    wallet.signAndSendSerialized.mockImplementationOnce(
      (txs) =>
        new Promise(
          (r) =>
            (release = () =>
              r(
                signed(
                  txs.map(() => ({ signature: 'sigW' })),
                  txs,
                ),
              )),
        ),
    )
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent(s.getByLabelText('Approve each coin separately (for slower phones)'), 'valueChange', true)
    expect(JSON.parse((await AsyncStorage.getItem('narrative-baskets:buy-mode:v1'))!)).toMatchObject({ perCoin: true })
    const pressed = fireEvent.press(s.getByText('Launch 2 moons, one approval each'))
    await waitFor(() => expect(s.getByText(/Launching 1 of 2: WIF…/)).toBeTruthy())
    await act(async () => release())
    await pressed
    await waitFor(() => expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(2))
    // One transaction per request: each coin's fresh build.
    expect(wallet.signAndSendSerialized.mock.calls.map((c) => Array.from(c[0][0]!))).toEqual([[40], [42]])
    expect(bodies.map((b) => b.coinIds)).toEqual([undefined, ['wif'], ['popcat']])
    await waitFor(() => expect(s.getAllByText('View on Solscan ›')).toHaveLength(2))
  })

  it('switches to per-coin mode by itself after the wallet timed out on the whole basket', async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () => {
      throw new WalletTimeoutError([{}, {}])
    })
    stubFetch({ '/swap/build': () => swapBuild(), '/swap/status': () => ({ statuses: [] }) })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    await waitFor(() => expect(s.getByText(/from now on you approve each coin separately/)).toBeTruthy())
    expect(JSON.parse((await AsyncStorage.getItem('narrative-baskets:buy-mode:v1'))!)).toEqual({
      perCoin: true,
      auto: true,
    })
  })

  it('offers to retry the missing coins of a partial basket', async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () =>
      signed([{ signature: 'sig1' }, { error: 'the network refused it: insufficient funds' }]),
    )
    const bodies: { coinIds?: string[] }[] = []
    stubFetch({
      '/swap/build': (_u, init) => {
        bodies.push(JSON.parse(String(init?.body)))
        return swapBuild()
      },
      '/swap/status': () => ({ statuses: [{ signature: 'sig1', state: 'confirmed', err: null }] }),
    })
    const s = await render(withQuery(<BuyScreen />))
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Confirm and sign 2 swaps')).toBeTruthy())
    await fireEvent.press(s.getByText('Confirm and sign 2 swaps'))
    // BONK couldn't be prepared and POPCAT wasn't sent.
    await waitFor(() => expect(s.getByText('Retry 2 missing coins')).toBeTruthy(), { timeout: 5000 })
    await fireEvent.press(s.getByText('Retry 2 missing coins'))
    await waitFor(() => expect(bodies.at(-1)!.coinIds).toEqual(['bonk', 'popcat']))
  })

  it('needs a connected wallet', async () => {
    const saved = wallet.account
    wallet.account = undefined
    try {
      const s = await render(withQuery(<BuyScreen />))
      expect(s.getByText('Connect a wallet to continue.')).toBeTruthy()
      expect(s.getByText('Connect wallet')).toBeTruthy()
    } finally {
      wallet.account = saved
    }
  })
})

describe('Wallet test (debug)', () => {
  // The memo transaction needs a real 32-byte address as its fee payer.
  const saved = wallet.account
  beforeEach(() => {
    wallet.account = { address: 'D2J1MFUhrogSSgbZq9nCrpzACy4BNcxZNf5Nw7VvXg7B', label: 'test' }
  })
  afterEach(() => {
    wallet.account = saved
  })

  it('sends ONE memo transaction through the swap signing path and shows the result', async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async (txs) => {
      mwaLog('<- sign_and_send_transactions OK (1234 ms)')
      return signed([{ signature: 'memoSig' }], txs)
    })
    const s = await render(<DebugScreen />)
    await fireEvent.press(s.getByText('Test wallet'))
    await waitFor(() => expect(s.getByText(/The wallet signed and sent it in/)).toBeTruthy())
    expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(1)
    const [txs] = wallet.signAndSendSerialized.mock.calls[0]!
    expect(txs).toHaveLength(1)
    const m = getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(txs[0]!).messageBytes)
    expect(m.version).toBe('legacy')
    expect(m.staticAccounts[0]).toBe(wallet.account!.address)
    expect(s.getByText(/sign_and_send_transactions OK \(1234 ms\)/)).toBeTruthy()
    expect(s.getByText(/memo transaction built: legacy/)).toBeTruthy()
    expect(s.getByText('View on Solscan ›')).toBeTruthy()
  })

  it('the Simple routes switch is stored, and the buy screen then asks for simple routes', async () => {
    const s = await render(<DebugScreen />)
    await fireEvent(s.getByLabelText('Simple routes: legacy swaps without lookup tables'), 'valueChange', true)
    expect(JSON.parse((await AsyncStorage.getItem('narrative-baskets:buy-mode:v1'))!)).toEqual({
      perCoin: false,
      simpleRoutes: true,
    })
    await cleanup()
    const bodies: { simpleRoutes?: boolean }[] = []
    stubFetch({
      '/swap/build': (_u, init) => {
        bodies.push(JSON.parse(String(init?.body)))
        return swapBuild()
      },
    })
    const b = await render(withQuery(<BuyScreen />))
    await act(async () => {})
    await fireEvent.press(b.getByText('Preview'))
    await waitFor(() => expect(b.getByText(/Simple routes are on/)).toBeTruthy())
    expect(bodies[0]!.simpleRoutes).toBe(true)
  })

  it('the wallet experiment switches are saved on the phone', async () => {
    const s = await render(<DebugScreen />)
    await fireEvent(s.getByLabelText(/^Visible authorize/), 'valueChange', true)
    await fireEvent(s.getByLabelText(/^Sign only/), 'valueChange', true)
    expect(JSON.parse((await AsyncStorage.getItem('narrative-baskets:mwa-experiments:v1'))!)).toEqual({
      visibleAuthorize: true,
      signFirst: true,
    })
  })

  it("shows the wallet's error and how long it took", async () => {
    wallet.signAndSendSerialized.mockImplementationOnce(async () => {
      throw new WalletTimeoutError([{}])
    })
    const s = await render(<DebugScreen />)
    await fireEvent.press(s.getByText('Test wallet'))
    await waitFor(() => expect(s.getByText(/Failed after .* s: The wallet took longer than 90 seconds/)).toBeTruthy())
  })
})

describe('Tabs', () => {
  const routes = ['index', 'explore', 'baskets', 'profile'].map((name) => ({
    key: `${name}-k`,
    name,
    params: undefined,
  }))
  const titles: Record<string, string> = { index: 'Home', explore: 'Explore', baskets: 'Baskets', profile: 'Profile' }
  const descriptors = Object.fromEntries(routes.map((r) => [r.key, { options: { title: titles[r.name] } }]))

  it('glass tab bar: four labelled tabs, the active one selected; a tap ticks and switches tab', async () => {
    const emit = vi.fn(() => ({ defaultPrevented: false }))
    const navigateToTab = vi.fn()
    const s = await render(
      <GlassTabBar
        state={{ index: 0, routes } as never}
        descriptors={descriptors as never}
        emitter={{ emit } as never}
        navigateToTab={navigateToTab}
        insets={{ top: 0, bottom: 0, left: 0, right: 0 }}
      />,
    )
    for (const t of ['Home', 'Explore', 'Baskets', 'Profile']) expect(s.getByLabelText(t)).toBeTruthy()
    expect(s.getByLabelText('Home').props.accessibilityState).toEqual({ selected: true })
    expect(s.getByLabelText('Baskets').props.accessibilityState).toEqual({ selected: false })
    await fireEvent.press(s.getByLabelText('Baskets'))
    expect(Haptics.selectionAsync).toHaveBeenCalled()
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'baskets-k', canPreventDefault: true })
    expect(navigateToTab).toHaveBeenCalledWith('baskets-k')
    // The current tab, or a prevented press, doesn't navigate.
    navigateToTab.mockClear()
    await fireEvent.press(s.getByLabelText('Home'))
    emit.mockReturnValueOnce({ defaultPrevented: true })
    await fireEvent.press(s.getByLabelText('Profile'))
    expect(navigateToTab).not.toHaveBeenCalled()
  })

  it('Explore: coin search and every theme, ready to launch first, then Forming, with the count', async () => {
    stubFetch({ '/narratives': () => NARRATIVES })
    const s = await render(withQuery(<ExploreScreen />))
    expect(s.getByLabelText('Search any coin')).toBeTruthy()
    await waitFor(() => expect(s.getByTestId('theme-count').props.children).toBe('2 themes · 1 ready to launch'))
    await waitFor(() => expect(s.getByText('Cat-Themed')).toBeTruthy())
    // Meme can launch, so it comes first, even though Forming Cat-Themed is hotter (WARM 0.45 vs COOLING 0.2).
    const order = s.getAllByText(/^(Cat-Themed|Meme)$/).map((n) => n.props.children)
    expect(order).toEqual(['Meme', 'Cat-Themed'])
    expect(s.getByTestId('forming')).toBeTruthy()
    // Body-band chips with counts (Meme 20 = cold planet, Cat-Themed WARM = cooling star), and sort.
    await fireEvent.press(s.getByText('Cold planets 1'))
    await waitFor(() => expect(s.queryByText('Cat-Themed')).toBeNull())
    expect(s.getByText('Meme')).toBeTruthy()
    expect(s.getByTestId('theme-count').props.children).toBe('1 cold planet · 1 ready to launch')
    await fireEvent.press(s.getByText('Giant stars 0'))
    await waitFor(() =>
      expect(s.getByText('No giant stars right now. The market is quiet; try Cooling stars.')).toBeTruthy(),
    )
    await fireEvent.press(s.getByText('All 2'))
    await fireEvent.press(s.getByText('Most moons'))
    // Recycled rows keep their tree order, so order is checked in lib/themes.test; here: both are back.
    await waitFor(() => expect(s.getAllByText(/^(Cat-Themed|Meme)$/)).toHaveLength(2))
  })
})
