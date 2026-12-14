import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Alert } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// --- mocks: router, wallet, mode (Demo) ---
const push = vi.fn()
vi.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => push(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'meme-token' }),
}))

const ADDRESS = 'User1111111111111111111111111111111111111111'
const wallet = {
  account: { address: ADDRESS, label: 'test' } as { address: string; label: string } | undefined,
  connect: vi.fn(async () => ({ address: ADDRESS, label: 'test' })),
  disconnect: vi.fn(),
  signAndSendSerialized: vi.fn(async (txs: Uint8Array[]) => ({
    outcomes: txs.map((_, i) => ({ signature: `demosig${i + 1}` })),
    transactions: txs,
  })),
}
vi.mock('@/components/wallet-provider', () => ({ useWallet: () => wallet }))

const mode = { current: 'demo' as 'demo' | 'real', set: vi.fn() }
vi.mock('@/components/mode-provider', () => ({
  useMode: () => ({ mode: mode.current, isDemo: mode.current === 'demo', cluster: {}, setMode: mode.set }),
}))

import BasketScreen from '@/app/basket/[id]'
import DemoBuyScreen from '@/app/demo-buy/[id]'
import HomeScreen from '@/app/index'
import PortfolioScreen from '@/app/portfolio'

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
  it('shows the demo banner, the mode switch, the faucet and My baskets', async () => {
    const calls = stubFetch({
      '/narratives': () => ({ body: NARRATIVES }),
      '/demo/faucet': () => ({ body: { signature: 'fsig', amount: 10, balance: 10, mint: 'devusdc' } }),
    })
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {})
    const s = await render(withQuery(<HomeScreen />))
    expect(s.getByText('Demo mode: devnet play money')).toBeTruthy()
    expect(s.getByText(/needs no\s+SOL/)).toBeTruthy()
    await fireEvent.press(s.getByText('Real (mainnet)'))
    expect(mode.set).toHaveBeenCalledWith('real')

    await fireEvent.press(s.getByText('Get 10 demo USDC'))
    await waitFor(() => expect(alert).toHaveBeenCalled())
    expect(calls.find((c) => c.path === '/demo/faucet')!.body).toEqual({ userPublicKey: ADDRESS })
    expect(alert.mock.calls[0]![1]).toMatch(/10 demo USDC arrived/)

    await fireEvent.press(s.getByText('My baskets'))
    expect(push).toHaveBeenCalledWith('/portfolio')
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
    await waitFor(() => expect(s.getByText('Buy with demo USDC (devnet)')).toBeTruthy())
    expect(s.getByText('Demo mode: devnet play money')).toBeTruthy()
    await fireEvent.press(s.getByText('Buy with demo USDC (devnet)'))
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
    expect(s.getByText(/Live Jupiter mainnet quote via Whirlpool/)).toBeTruthy()
    expect(s.getByText(/From the CoinGecko price/)).toBeTruthy()
    expect(calls.find((c) => c.path === '/demo/swap/build')!.body).toEqual({
      userPublicKey: ADDRESS,
      categoryId: 'meme-token',
      amountUsd: 5,
    })

    await fireEvent.press(s.getByText('Buy for 5 demo USDC'))
    await waitFor(() => expect(s.getByText('Basket bought (devnet)')).toBeTruthy(), { timeout: 5000 })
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
    await waitFor(() => expect(s.getByText(/Not enough demo USDC/)).toBeTruthy())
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
    await waitFor(() => expect(s.getByText('Buy for 5 demo USDC')).toBeTruthy())
    await fireEvent.press(s.getByText('Buy for 5 demo USDC'))
    await waitFor(() => expect(s.getByText(/didn't sign/)).toBeTruthy())
    expect(s.getByText('Buy for 5 demo USDC')).toBeTruthy()
  })
})

describe('My baskets', () => {
  it('shows the demo coins valued at mainnet prices', async () => {
    stubFetch({ '/demo/portfolio/User1111111111111111111111111111111111111111': () => ({ body: PORTFOLIO }) })
    const s = await render(withQuery(<PortfolioScreen />))
    await waitFor(() => expect(s.getByText('$4.98')).toBeTruthy())
    expect(s.getByText(/5\.1 NOS/)).toBeTruthy()
    expect(s.getByText('$1.48')).toBeTruthy()
    await fireEvent.press(s.getByText('AI ›'))
    expect(push).toHaveBeenCalledWith({
      pathname: '/basket/[id]',
      params: { id: 'artificial-intelligence', name: 'AI' },
    })
  })

  it('needs a connected wallet', async () => {
    wallet.account = undefined
    stubFetch({})
    const s = await render(withQuery(<PortfolioScreen />))
    expect(s.getByText('Connect a wallet to see your demo baskets.')).toBeTruthy()
  })
})
