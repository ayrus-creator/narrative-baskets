import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Alert } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// --- mocks: router, wallet, mode (Demo) ---
const push = vi.fn()
const params = { current: { id: 'meme-token' } as Record<string, string> }
vi.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => push(...a), replace: (...a: unknown[]) => push(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => params.current,
}))

const ADDRESS = 'User1111111111111111111111111111111111111111'
const wallet = {
  account: { address: ADDRESS, label: 'test' } as { address: string; label: string } | undefined,
  connect: vi.fn(async () => ({ address: ADDRESS, label: 'test' })),
  disconnect: vi.fn(),
  signAndSendSerialized: vi.fn(async (txs: Uint8Array[], _summary?: unknown) => ({
    outcomes: txs.map((_, i) => ({ signature: `demosig${i + 1}` })),
    transactions: txs,
  })),
  instantAllowed: true,
  findSent: vi.fn(async (txs: Uint8Array[], _cache: unknown) => txs.map((): string | undefined => undefined)),
  blockHeight: vi.fn(async () => 1),
  tryInstantly: vi.fn(async () => {
    wallet.account = { address: ADDRESS, label: 'Demo account' }
    return wallet.account
  }),
}
vi.mock('@/components/wallet-provider', () => ({ useWallet: () => wallet }))

const mode = { current: 'demo' as 'demo' | 'real', set: vi.fn() }
vi.mock('@/components/mode-provider', () => ({
  useMode: () => ({ mode: mode.current, isDemo: mode.current === 'demo', cluster: {}, setMode: mode.set }),
}))

import BasketScreen from '@/app/basket/[id]'
import DemoBuyScreen from '@/app/demo-buy/[id]'
import HomeScreen from '@/app/(tabs)/index'
import PortfolioScreen from '@/app/(tabs)/baskets'
import ProfileScreen from '@/app/(tabs)/profile'
import CashOutScreen from '@/app/cashout/[id]'
import WatchlistScreen from '@/app/watchlist/[id]'
import { BookKeeper, GuardianNotifier } from '@/components/guardian'
import { WELCOMED_KEY } from '@/components/welcome'
import * as Notifications from 'expo-notifications'
import { purchasesKey, type Purchase } from '@/lib/purchases'

function withQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
}

type Reply = { status?: number; body: unknown }
function stubFetch(routes: Record<string, (init?: RequestInit) => Reply>) {
  const calls: { path: string; body?: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const h = routes[path]
    if (!h) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    const r = h(init)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return calls
}

const now = new Date().toISOString()
const NARRATIVES = { updatedAt: now, universeUpdatedAt: now, basketUsd: 100, narratives: [], watchlist: [] }
const PORTFOLIO = {
  cluster: 'devnet',
  owner: ADDRESS,
  snapshotUpdatedAt: now,
  usdc: 5,
  totalUsd: 4.98,
  holdings: [
    {
      coinId: 'nosana',
      symbol: 'NOS',
      name: 'Nosana',
      mainnetMint: 'nos',
      devnetMint: 'devnos',
      amount: 5.1,
      amountRaw: '5100000',
      decimals: 6,
      priceUsd: 0.29,
      valueUsd: 1.48,
      themes: [{ id: 'artificial-intelligence', name: 'AI' }],
    },
  ],
}
let builds = 0
function demoBuild() {
  builds++
  return {
    cluster: 'devnet',
    categoryId: 'meme-token',
    builtAt: now,
    userPublicKey: ADDRESS,
    feePayer: 'Treasury111111111111111111111111111111111',
    input: { asset: 'USDC', mint: 'devusdc', amountUsd: 5, amount: 5 },
    legs: [
      {
        coinId: 'dogwifcoin',
        symbol: 'WIF',
        name: 'dogwifhat',
        weight: 0.5,
        usdIn: 2.5,
        mainnetMint: 'wif',
        devnetMint: 'devwif',
        decimals: 6,
        amountOut: 3.2,
        amountSource: 'jupiter',
        priceImpact: 0.001,
        route: ['Whirlpool'],
      },
      {
        coinId: 'bonk',
        symbol: 'BONK',
        name: 'Bonk',
        weight: 0.5,
        usdIn: 2.5,
        mainnetMint: 'bonk',
        devnetMint: 'devbonk',
        decimals: 5,
        amountOut: 150000,
        amountSource: 'price',
        priceImpact: null,
        route: [],
      },
    ],
    // Each build is a different transaction (a fresh blockhash).
    transaction: Buffer.from([builds, 9, 9]).toString('base64'),
    lastValidBlockHeight: 100,
    balances: { usdc: 10 },
    warnings: [],
  }
}

beforeEach(async () => {
  await AsyncStorage.clear()
  push.mockReset()
  wallet.signAndSendSerialized.mockClear()
  wallet.account = { address: ADDRESS, label: 'test' }
  wallet.tryInstantly.mockClear()
  params.current = { id: 'meme-token' }
  mode.current = 'demo'
  mode.set.mockReset()
  builds = 0
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Home (Demo mode)', () => {
  it('shows the demo banner and the faucet', async () => {
    const calls = stubFetch({
      '/narratives': () => ({ body: NARRATIVES }),
      '/demo/faucet': () => ({ body: { signature: 'fsig', amount: 10, balance: 10, mint: 'devusdc' } }),
    })
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {})
    const s = await render(withQuery(<HomeScreen />))
    expect(s.getByText('Demo mode: devnet play money')).toBeTruthy()
    expect(s.getByText(/needs no\s+SOL/)).toBeTruthy()

    await fireEvent.press(s.getByText('Get 10 demo USDC'))
    await waitFor(() => expect(alert).toHaveBeenCalled())
    expect(calls.find((c) => c.path === '/demo/faucet')!.body).toEqual({ userPublicKey: ADDRESS })
    expect(alert.mock.calls[0]![1]).toMatch(/10 demo USDC arrived/)
  })

  it('Profile tab: the Demo / Real switch', async () => {
    stubFetch({})
    const s = await render(withQuery(<ProfileScreen />))
    expect(s.getByText('Mode')).toBeTruthy()
    await fireEvent.press(s.getByText('Real (mainnet)'))
    expect(mode.set).toHaveBeenCalledWith('real')
    expect(s.getByText('How it works (README) ›')).toBeTruthy()
  })

  it('Real mode: no banner, no faucet', async () => {
    mode.current = 'real'
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }) })
    const s = await render(withQuery(<HomeScreen />))
    expect(s.queryByText('Demo mode: devnet play money')).toBeNull()
    expect(s.queryByText('Get 10 demo USDC')).toBeNull()
  })
})

describe('Basket factsheet (Demo mode)', () => {
  it('buys through the demo screen', async () => {
    stubFetch({
      '/baskets/meme-token': () => ({
        body: {
          updatedAt: now,
          category: { id: 'meme-token', name: 'Meme' },
          status: 'ok',
          basketUsd: 100,
          heat: { label: 'COOLING', score: 0.2 },
          riskometer: null,
          exitCost: null,
          tokens: [],
          rejected: [],
        },
      }),
    })
    const s = await render(withQuery(<BasketScreen />))
    await waitFor(() => expect(s.getByText('Launch into orbit (demo USDC, devnet)')).toBeTruthy())
    expect(s.getByText('Demo mode: devnet play money')).toBeTruthy()
    await fireEvent.press(s.getByText('Launch into orbit (demo USDC, devnet)'))
    expect(push).toHaveBeenCalledWith({ pathname: '/demo-buy/[id]', params: { id: 'meme-token' } })
  })
})

describe('Demo buy', () => {
  it('previews, rebuilds, signs the ONE co-signed transaction, and confirms on devnet', async () => {
    const calls = stubFetch({
      '/demo/portfolio/User1111111111111111111111111111111111111111': () => ({ body: PORTFOLIO }),
      '/demo/swap/build': () => ({ body: demoBuild() }),
      '/demo/swap/status': () => ({ body: { statuses: [{ signature: 'demosig1', state: 'confirmed', err: null }] } }),
    })
    const s = await render(withQuery(<DemoBuyScreen />))
    await waitFor(() => expect(s.getByText('5')).toBeTruthy())
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('3.2 WIF for $2.50')).toBeTruthy())
    // The preview reveals the basket's coins as badges.
    expect(s.getByText(/^Your (Meme )?orbit: \d moons?$/)).toBeTruthy()
    await fireEvent(s.getByTestId('orbit-capture'), 'layout', { nativeEvent: { layout: { width: 360, height: 300 } } })
    expect(s.getByLabelText('WIF in orbit')).toBeTruthy()
    expect(s.getByText(/Live Jupiter mainnet quote via Whirlpool/)).toBeTruthy()
    expect(s.getByText(/From the CoinGecko price/)).toBeTruthy()
    expect(calls.find((c) => c.path === '/demo/swap/build')!.body).toEqual({
      userPublicKey: ADDRESS,
      categoryId: 'meme-token',
      amountUsd: 5,
    })

    await fireEvent.press(s.getByText('Launch into orbit for 5 demo USDC'))
    await waitFor(() => expect(s.getByText('Launched into orbit (devnet)')).toBeTruthy(), { timeout: 5000 })
    // The celebration: the coins land in the basket.
    await fireEvent(s.getByTestId('orbit-launch'), 'layout', { nativeEvent: { layout: { width: 360, height: 400 } } })
    expect(s.getByText(/^You’re in orbit: (Meme, )?\d moons?$/)).toBeTruthy()
    // Rebuilt before signing: the wallet got the SECOND build's transaction, alone.
    expect(calls.filter((c) => c.path === '/demo/swap/build')).toHaveLength(2)
    expect(wallet.signAndSendSerialized).toHaveBeenCalledTimes(1)
    expect([...wallet.signAndSendSerialized.mock.calls[0]![0][0]!]).toEqual([2, 9, 9])
    expect(calls.find((c) => c.path === '/demo/swap/status')!.body).toEqual({ signatures: ['demosig1'] })
    expect(s.getByText('View on Solscan (devnet) ›')).toBeTruthy()
  })

  it('not enough demo USDC: says so and offers the faucet', async () => {
    stubFetch({
      '/demo/portfolio/User1111111111111111111111111111111111111111': () => ({ body: { ...PORTFOLIO, usdc: 0 } }),
      '/demo/swap/build': () => ({
        status: 422,
        body: { error: 'Not enough demo USDC: this buy needs 5, the wallet has 0.', code: 'insufficient_balance' },
      }),
    })
    const s = await render(withQuery(<DemoBuyScreen />))
    await act(async () => {})
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText(/You don't have enough demo USDC/)).toBeTruthy())
    expect(s.getAllByText('Get 10 demo USDC')).toHaveLength(2)
    expect(wallet.signAndSendSerialized).not.toHaveBeenCalled()
  })

  it("shows the wallet's refusal and keeps the preview", async () => {
    stubFetch({
      '/demo/portfolio/User1111111111111111111111111111111111111111': () => ({ body: PORTFOLIO }),
      '/demo/swap/build': () => ({ body: demoBuild() }),
    })
    wallet.signAndSendSerialized.mockImplementationOnce(async () => {
      throw Object.assign(new Error('declined'), { code: 'ERROR_NOT_SIGNED' })
    })
    const s = await render(withQuery(<DemoBuyScreen />))
    await act(async () => {})
    await fireEvent.press(s.getByText('Preview'))
    await waitFor(() => expect(s.getByText('Launch into orbit for 5 demo USDC')).toBeTruthy())
    await fireEvent.press(s.getByText('Launch into orbit for 5 demo USDC'))
    await waitFor(() => expect(s.getByText(/You declined/)).toBeTruthy())
    expect(s.getByText('Launch into orbit for 5 demo USDC')).toBeTruthy()
  })
})

const PURCHASE: Purchase = {
  id: 'buysig1',
  categoryId: 'artificial-intelligence',
  categoryName: 'AI',
  boughtAt: '2026-12-10T12:00:00.000Z',
  paidUsd: 4,
  coins: [
    { symbol: 'NOS', name: 'Nosana', mainnetMint: 'nos', amount: 5.1, amountRaw: '5100000' },
    { symbol: 'GRIFFAIN', name: 'Griffain', mainnetMint: 'grif', amount: 10, amountRaw: '10000000' },
  ],
}
const CHECK = {
  snapshotUpdatedAt: now,
  coins: {
    nos: { coinId: 'nosana', symbol: 'NOS', name: 'Nosana', mint: 'nos', priceUsd: 0.3, status: 'pass', failures: [] },
    grif: {
      coinId: 'griffain',
      symbol: 'GRIFFAIN',
      name: 'Griffain',
      mint: 'grif',
      priceUsd: 0.2,
      status: 'fail',
      failures: [
        {
          check: 'liquidity',
          short: 'pool too small',
          plain: 'Its biggest trading pool holds only $120k (minimum $250k).',
        },
      ],
    },
  },
  themes: {
    'artificial-intelligence': {
      id: 'artificial-intelligence',
      name: 'AI',
      trend: 'Steady',
      vsSolana7d: 0.01,
      buyable: true,
    },
  },
}
const PORTFOLIO_HELD = {
  ...PORTFOLIO,
  holdings: [
    { ...PORTFOLIO.holdings[0], amount: 6.1, amountRaw: '6100000', valueUsd: 1.77 },
    {
      coinId: 'griffain',
      symbol: 'GRIFFAIN',
      name: 'Griffain',
      mainnetMint: 'grif',
      devnetMint: 'devgrif',
      amount: 10,
      amountRaw: '10000000',
      decimals: 6,
      priceUsd: 0.2,
      valueUsd: 2,
      themes: [],
    },
  ],
}

describe('My orbits', () => {
  it('shows each basket bought: date, coins, value now, profit or loss, and a guardian warning', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    const calls = stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }),
      '/demo/check': () => ({ body: CHECK }),
    })
    const s = await render(withQuery(<PortfolioScreen />))
    // 5.1 NOS x $0.30 + 10 GRIFFAIN x $0.20 = $3.53, paid $4: -$0.47 (-11.8%).
    await waitFor(() => expect(s.getByText('$3.53')).toBeTruthy())
    expect(s.getByText('AI ›')).toBeTruthy()
    expect(s.getByText(/Bought Dec 10, 2026 for \$4\.00/)).toBeTruthy()
    expect(s.getAllByText('−$0.47 (−11.8%)').length).toBeGreaterThan(0)
    expect(s.getByText('5.1 NOS')).toBeTruthy()
    expect(s.getByText('⚠ GRIFFAIN no longer passes: pool too small. Consider leaving orbit.')).toBeTruthy()
    expect(calls.find((c) => c.path === '/demo/check')?.body).toEqual({
      categoryIds: ['artificial-intelligence'],
      mints: ['nos', 'grif'],
    })
    // The extra 1 NOS no purchase accounts for.
    expect(s.getByText('Earlier coins')).toBeTruthy()
    expect(s.getByText(/^1 NOS/)).toBeTruthy()
    await fireEvent.press(s.getByText('Leave the AI orbit'))
    expect(push).toHaveBeenCalledWith({ pathname: '/cashout/[id]', params: { id: 'buysig1' } })
  })

  it('needs a connected wallet, and offers the instant demo account', async () => {
    wallet.account = undefined
    stubFetch({})
    const s = await render(withQuery(<PortfolioScreen />))
    expect(s.getByText('Connect a wallet to see your demo orbits.')).toBeTruthy()
    expect(s.getByText('No wallet? Try instantly ›')).toBeTruthy()
  })
})

describe('Cash out', () => {
  it('quotes, then rebuilds and signs ONE transaction, and marks the basket cashed out', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([{ ...PURCHASE, pending: false }]))
    params.current = { id: 'buysig1' }
    let n = 0
    const calls = stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }),
      '/demo/check': () => ({ body: CHECK }),
      '/demo/cashout/build': () => {
        n++
        return {
          body: {
            cluster: 'devnet',
            legs: [
              {
                symbol: 'NOS',
                name: 'Nosana',
                mainnetMint: 'nos',
                devnetMint: 'devnos',
                amount: 5.1,
                amountRaw: '5100000',
                usdOut: 1.5,
                usdSource: 'jupiter',
              },
              {
                symbol: 'GRIFFAIN',
                name: 'Griffain',
                mainnetMint: 'grif',
                devnetMint: 'devgrif',
                amount: 10,
                amountRaw: '10000000',
                usdOut: 2,
                usdSource: 'price',
              },
            ],
            usdcOut: 3.5,
            transaction: Buffer.from([n, 4, 4]).toString('base64'),
            lastValidBlockHeight: 1,
            warnings: [],
          },
        }
      },
      '/demo/swap/status': () => ({ body: { statuses: [{ signature: 'demosig1', state: 'confirmed', err: null }] } }),
    })
    const s = await render(withQuery(<CashOutScreen />))
    await waitFor(() => expect(s.getByText('Leave orbit for $3.50')).toBeTruthy())
    expect(calls.find((c) => c.path === '/demo/cashout/build')?.body).toEqual({
      userPublicKey: ADDRESS,
      coins: [
        { mainnetMint: 'nos', amountRaw: '5100000' },
        { mainnetMint: 'grif', amountRaw: '10000000' },
      ],
    })
    expect(s.getByText('−$0.50 (−12.5%)')).toBeTruthy()
    await fireEvent.press(s.getByText('Leave orbit for $3.50'))
    await waitFor(() => expect(s.getByText('You left orbit (devnet)')).toBeTruthy(), { timeout: 5_000 })
    // The second (fresh) build is the one signed, with a summary for the approval sheet.
    const [txs, summary] = wallet.signAndSendSerialized.mock.calls[0]!
    expect([...txs[0]!]).toEqual([2, 4, 4])
    expect(summary).toMatchObject({ pay: '5.1 NOS, 10 GRIFFAIN', get: ['3.50 demo USDC'] })
    const saved = JSON.parse((await AsyncStorage.getItem(purchasesKey(ADDRESS)))!) as Purchase[]
    expect(saved[0]!.cashedOut).toMatchObject({ signature: 'demosig1', usdcOut: 3.5 })
    expect(saved[0]!.leaving).toBeUndefined()
  })

  const LEAVING = { at: new Date().toISOString(), transaction: 'AQID', usdcOut: 3.5, lastValidBlockHeight: 999 }

  it('sell confirmed after the app resumes: picks up the leave by its signature, no new quote', async () => {
    // The wallet round trip lost the screen: the book still has the leave, with the signature it returned.
    await AsyncStorage.setItem(
      purchasesKey(ADDRESS),
      JSON.stringify([{ ...PURCHASE, leaving: { ...LEAVING, signature: 'outsig' } }]),
    )
    params.current = { id: 'buysig1' }
    const calls = stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }), // balances not caught up yet
      '/demo/check': () => ({ body: CHECK }),
      '/demo/swap/status': () => ({ body: { statuses: [{ signature: 'outsig', state: 'confirmed', err: null }] } }),
    })
    const s = await render(withQuery(<CashOutScreen />))
    await waitFor(() => expect(s.getByText('You left orbit (devnet)')).toBeTruthy(), { timeout: 5_000 })
    expect(s.getByText('3.50 demo USDC is back in your wallet.')).toBeTruthy()
    expect(calls.some((c) => c.path === '/demo/cashout/build')).toBe(false)
    expect(calls.find((c) => c.path === '/demo/swap/status')!.body).toEqual({ signatures: ['outsig'] })
    const saved = JSON.parse((await AsyncStorage.getItem(purchasesKey(ADDRESS)))!) as Purchase[]
    expect(saved[0]!.cashedOut).toMatchObject({ signature: 'outsig', usdcOut: 3.5 })
  })

  it('an orbit already left shows that (no error, no Try again) when the server finds nothing to sell', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    params.current = { id: 'buysig1' }
    stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }),
      '/demo/check': () => ({ body: CHECK }),
      '/demo/cashout/build': () => ({
        status: 422,
        body: { error: 'Nothing to cash out', code: 'nothing_to_sell' },
      }),
    })
    const s = await render(withQuery(<CashOutScreen />))
    await waitFor(() => expect(s.getByText('You’ve already left this orbit')).toBeTruthy())
    expect(s.queryByText('Try again')).toBeNull()
    await fireEvent.press(s.getByText('Back to My orbits'))
    expect(push).toHaveBeenCalledWith('/baskets')
    const saved = JSON.parse((await AsyncStorage.getItem(purchasesKey(ADDRESS)))!) as Purchase[]
    expect(saved[0]!.cashedOut).toMatchObject({ usdcOut: null, auto: true })
  })

  it('BookKeeper closes a leave in flight by its signature with no screen open', async () => {
    await AsyncStorage.setItem(
      purchasesKey(ADDRESS),
      JSON.stringify([{ ...PURCHASE, leaving: { ...LEAVING, signature: 'outsig' } }]),
    )
    stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }),
      '/demo/swap/status': () => ({ body: { statuses: [{ signature: 'outsig', state: 'confirmed', err: null }] } }),
    })
    await render(withQuery(<BookKeeper />))
    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(purchasesKey(ADDRESS)))!) as Purchase[]
      expect(saved[0]!.cashedOut).toMatchObject({ signature: 'outsig', usdcOut: 3.5 })
    })
  })
})

describe('My orbits: reconciling with the wallet', () => {
  const EMPTY = { ...PORTFOLIO, usdc: 23.5, holdings: [], totalUsd: 0, knownMints: ['nos', 'grif'] }

  it('an orbit whose coins are all gone moves to Past orbits and is never counted in the total', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([{ ...PURCHASE, pending: false }]))
    stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: EMPTY }),
      '/demo/check': () => ({ body: CHECK }),
    })
    const s = await render(withQuery(<PortfolioScreen />))
    await waitFor(() => expect(s.getByText('Past orbits (1)')).toBeTruthy())
    expect(s.getByText('Your orbits (0)')).toBeTruthy()
    expect(s.queryByText('AI ›')).toBeNull()
    // Only the USDC: the closed orbit's $3.53 isn't added on top.
    expect(s.getByText(/You have 23\.5 demo USDC/)).toBeTruthy()
    expect(s.queryByText(/in orbits/)).toBeNull()
  })

  it('never closes on a read from a server still warming up (no coin list yet)', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([{ ...PURCHASE, pending: false }]))
    stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: { ...EMPTY, snapshotUpdatedAt: null, knownMints: undefined } }),
      '/demo/check': () => ({ body: CHECK }),
    })
    const s = await render(withQuery(<PortfolioScreen />))
    await waitFor(() => expect(s.getByText('Your orbits (1)')).toBeTruthy())
    expect(s.queryByText(/Past orbits/)).toBeNull()
  })

  it('BookKeeper writes the reconciled close into the book', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([{ ...PURCHASE, pending: false }]))
    stubFetch({ [`/demo/portfolio/${ADDRESS}`]: () => ({ body: EMPTY }) })
    await render(withQuery(<BookKeeper />))
    await waitFor(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(purchasesKey(ADDRESS)))!) as Purchase[]
      expect(saved[0]!.cashedOut).toMatchObject({ usdcOut: null, auto: true })
    })
  })
})

describe('Guardian', () => {
  it('sends one local notification per new warning when the app opens', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO_HELD }),
      '/demo/check': () => ({ body: CHECK }),
    })
    const schedule = vi.mocked(Notifications.scheduleNotificationAsync)
    schedule.mockClear()
    await render(withQuery(<GuardianNotifier />))
    await waitFor(() => expect(schedule).toHaveBeenCalledTimes(1))
    expect(schedule.mock.calls[0]![0]).toMatchObject({
      content: { title: 'Orbit warning', body: 'GRIFFAIN no longer passes: pool too small. Consider leaving orbit.' },
    })
    await cleanup()
    // Opened again: the same warning isn't sent twice.
    await render(withQuery(<GuardianNotifier />))
    await act(async () => new Promise((r) => setTimeout(r, 200)))
    expect(schedule).toHaveBeenCalledTimes(1)
  })
})

describe('Watchlist theme', () => {
  it('shows the banner, the safe coins with checks, and the rest grouped by reason', async () => {
    params.current = { id: 'cats', name: 'Cats' }
    stubFetch({
      '/watchlist/cats': () => ({
        body: {
          updatedAt: now,
          id: 'cats',
          name: 'Cats',
          trend: 'Fading',
          vsSolana7d: -0.021,
          needed: 4,
          passing: 3,
          banner: 'Can’t hold an orbit yet: needs 4 moons, has 3',
          passed: [
            {
              coinId: 'popcat',
              symbol: 'POPCAT',
              name: 'Popcat',
              passed: true,
              plain: ['Has traded for 400 days (minimum 30).'],
              failures: [],
            },
          ],
          failedGroups: [
            {
              check: 'liquidity',
              title: '1 coin has trading pools that are too small.',
              coins: [
                {
                  coinId: 'mew',
                  symbol: 'MEW',
                  name: 'cat in a dogs world',
                  passed: false,
                  plain: [],
                  failures: [
                    {
                      check: 'liquidity',
                      short: 'pool too small',
                      plain: 'Its biggest trading pool holds only $90k (minimum $250k).',
                    },
                  ],
                },
              ],
            },
          ],
        },
      }),
    })
    const s = await render(withQuery(<WatchlistScreen />))
    await waitFor(() => expect(s.getByText('Can’t hold an orbit yet: needs 4 moons, has 3')).toBeTruthy())
    expect(s.getByText('Fading')).toBeTruthy()
    expect(s.getByText('−2.1% vs Solana this week')).toBeTruthy()
    expect(s.getByText('• Has traded for 400 days (minimum 30).')).toBeTruthy()
    expect(s.getByText('1 coin has trading pools that are too small.')).toBeTruthy()
    expect(s.getByText('• Its biggest trading pool holds only $90k (minimum $250k).')).toBeTruthy()
  })
})

describe('First run', () => {
  it('"Try it now" makes the demo account, funds it with 10 demo USDC, and lands on the themes', async () => {
    wallet.account = undefined
    const calls = stubFetch({
      '/narratives': () => ({ body: NARRATIVES }),
      '/demo/faucet': () => ({ body: { signature: 'f', amount: 10, balance: 10 } }),
      [`/demo/portfolio/${ADDRESS}`]: () => ({ body: { ...PORTFOLIO, usdc: 10, holdings: [], totalUsd: 0 } }),
    })
    const s = await render(withQuery(<HomeScreen />))
    await waitFor(() => expect(s.getByText('Try it now (no wallet needed)')).toBeTruthy())
    expect(s.getByText('Connect your wallet')).toBeTruthy()
    await fireEvent.press(s.getByText('Try it now (no wallet needed)'))
    await waitFor(() => expect(calls.some((c) => c.path === '/demo/faucet')).toBe(true))
    expect(calls.find((c) => c.path === '/demo/faucet')?.body).toEqual({ userPublicKey: ADDRESS })
    expect(wallet.tryInstantly).toHaveBeenCalled()
    expect(await AsyncStorage.getItem(WELCOMED_KEY)).toBe('1')
  })

  it('is not shown once dismissed', async () => {
    wallet.account = undefined
    await AsyncStorage.setItem(WELCOMED_KEY, '1')
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }) })
    const s = await render(withQuery(<HomeScreen />))
    await waitFor(() => expect(s.getByText('Planets you can orbit')).toBeTruthy())
    expect(s.queryByText('Try it now (no wallet needed)')).toBeNull()
    expect(s.getByText('No wallet? Try instantly ›')).toBeTruthy()
  })
})
