import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const push = vi.fn()
let params: Record<string, string> = { id: 'dogwifcoin' }
vi.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => push(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => params,
}))

import CoinScreen from '@/app/coin/[id]'
import { CoinSearch } from '@/components/coin-search'
import { addRecent, loadRecent, MAX_RECENT, RECENT_KEY } from '@/lib/recent-searches'

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const RESULTS = [
  {
    id: 'dogwifcoin',
    name: 'dogwifhat',
    symbol: 'WIF',
    thumb: 'https://img/wif.png',
    marketCapRank: 90,
    priceUsd: 0.1101,
    change24h: -0.032,
    mint: WIF_MINT,
    onSolana: true,
  },
  {
    id: 'bitcoin',
    name: 'Bitcoin',
    symbol: 'BTC',
    thumb: null,
    marketCapRank: 1,
    priceUsd: 64250,
    change24h: 0.01,
    mint: null,
    onSolana: false,
  },
]

function withQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
}

function stubFetch(routes: Record<string, (u: URL) => { status?: number; body: unknown }>) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (raw: string) => {
    urls.push(raw)
    const u = new URL(raw)
    const h = routes[u.pathname]
    if (!h) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    const r = h(u)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return urls
}

beforeEach(async () => {
  push.mockClear()
  params = { id: 'dogwifcoin' }
  await AsyncStorage.clear()
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
})

describe('recent searches', () => {
  it('keeps the newest first, without duplicates, at most MAX_RECENT', async () => {
    for (let i = 0; i < MAX_RECENT + 2; i++)
      await addRecent({ id: `c${i}`, name: `C${i}`, symbol: `C${i}`, thumb: null })
    await addRecent({ id: 'c5', name: 'C5', symbol: 'C5', thumb: null })
    const list = await loadRecent()
    expect(list).toHaveLength(MAX_RECENT)
    expect(list.map((c) => c.id).slice(0, 3)).toEqual(['c5', 'c9', 'c8'])
    await AsyncStorage.setItem(RECENT_KEY, 'not json')
    expect(await loadRecent()).toEqual([])
  })
})

describe('CoinSearch (Home)', () => {
  it('searches once the typing pauses, greys out coins not on Solana', async () => {
    const urls = stubFetch({ '/search': () => ({ body: { query: 'wif', results: RESULTS } }) })
    const s = await render(withQuery(<CoinSearch debounceMs={40} />))
    const input = s.getByLabelText('Search any coin')
    await fireEvent.changeText(input, 'w')
    await fireEvent.changeText(input, 'wi')
    await fireEvent.changeText(input, 'wif')
    await waitFor(() => expect(s.getByText('dogwifhat')).toBeTruthy())
    // One request, for the final text only.
    expect(urls.filter((u) => u.includes('/search'))).toEqual([expect.stringMatching(/\/search\?q=wif$/)])
    expect(s.getByText('$0.1101')).toBeTruthy()
    expect(s.getByText('(−3.2%)')).toBeTruthy()
    expect(s.getByText('BTC · not on Solana')).toBeTruthy()
    // A coin not on Solana can't be opened.
    await fireEvent.press(s.getByLabelText('Bitcoin (BTC), not on Solana'))
    expect(push).not.toHaveBeenCalled()
  })

  it('opens a coin, saves it as a recent search, and can clear the list', async () => {
    stubFetch({ '/search': () => ({ body: { query: 'wif', results: RESULTS } }) })
    const s = await render(withQuery(<CoinSearch debounceMs={0} />))
    await fireEvent.changeText(s.getByLabelText('Search any coin'), 'wif')
    await waitFor(() => expect(s.getByText('dogwifhat')).toBeTruthy())
    await fireEvent.press(s.getByLabelText('dogwifhat (WIF)'))
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith({
        pathname: '/coin/[id]',
        params: { id: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat', mint: WIF_MINT },
      }),
    )
    expect((await loadRecent()).map((c) => c.id)).toEqual(['dogwifcoin'])

    // Cleared text + focus: recent searches show.
    await fireEvent.press(s.getByLabelText('Clear search'))
    await fireEvent(s.getByLabelText('Search any coin'), 'focus')
    await waitFor(() => expect(s.getByText('Recent searches')).toBeTruthy())
    await fireEvent.press(s.getByText('Clear'))
    await waitFor(() => expect(s.queryByText('Recent searches')).toBeNull())
    expect(await loadRecent()).toEqual([])
  })

  it('says when nothing matches', async () => {
    stubFetch({ '/search': () => ({ body: { query: 'zzz', results: [] } }) })
    const s = await render(withQuery(<CoinSearch debounceMs={0} />))
    await fireEvent.changeText(s.getByLabelText('Search any coin'), 'zzzz')
    await waitFor(() => expect(s.getByText('No coins match “zzzz”.')).toBeTruthy())
  })
})

const CHECK = {
  id: 'dogwifcoin',
  name: 'dogwifhat',
  symbol: 'WIF',
  image: null,
  mint: WIF_MINT,
  onSolana: true,
  priceUsd: 0.1101,
  change: { h24: -0.032, d7: -0.117, d30: 0.2 },
  marketCapUsd: 110_000_000,
  volume24hUsd: 35_400_000,
  verdict: {
    basketSafe: true,
    title: 'Basket-safe',
    summary: 'Passes all 2 safety checks, including selling $100 for USDC.',
    checks: [
      { id: 'liquidity', name: 'l', status: 'pass', plain: 'Its biggest trading pool holds $5.0M (minimum $250k).' },
      { id: 'exit_impact', name: 'e', status: 'pass', plain: 'Selling your share now costs 0.05%.' },
    ],
    exitTestUsd: 100,
  },
  themes: [{ id: 'solana-meme-coins', name: 'Solana Meme' }],
  checkedAt: new Date().toISOString(),
}

describe('Coin screen', () => {
  it('shows price, changes, the chart, a Basket-safe verdict and the themes holding it', async () => {
    const urls = stubFetch({
      '/coin/dogwifcoin': () => ({ body: CHECK }),
      [`/chart/coin/${WIF_MINT}`]: () => ({
        body: { mint: WIF_MINT, tf: '1d', pool: 'p', candles: [], change: null, message: 'No history.' },
      }),
    })
    const s = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(s.getByText('Basket-safe ✓')).toBeTruthy())
    expect(s.getByText('$0.1101')).toBeTruthy()
    expect(s.getByText('(−11.7%)')).toBeTruthy()
    expect(s.getByText('(+20.0%)')).toBeTruthy()
    expect(s.getByText('Market value $110.0M')).toBeTruthy()
    expect(s.getByText('Traded in 24h $35.4M')).toBeTruthy()
    expect(s.getByText('Selling your share now costs 0.05%.')).toBeTruthy()
    await waitFor(() => expect(s.getByText('No history.')).toBeTruthy())
    expect(urls.some((u) => u.includes(`/chart/coin/${WIF_MINT}?tf=1d`))).toBe(true)
    await fireEvent.press(s.getByText('Solana Meme basket ›'))
    expect(push).toHaveBeenCalledWith({
      pathname: '/basket/[id]',
      params: { id: 'solana-meme-coins', name: 'Solana Meme' },
    })
  })

  it('says it is running the checks while the verdict loads', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const s = await render(withQuery(<CoinScreen />))
    expect(s.getByText(/Running the safety checks/)).toBeTruthy()
  })

  it('shows a Not basket-safe verdict with every failed check', async () => {
    stubFetch({
      '/coin/dogwifcoin': () => ({
        body: {
          ...CHECK,
          verdict: {
            ...CHECK.verdict,
            basketSafe: false,
            title: 'Not basket-safe',
            summary: "1 of 2 checks doesn't pass.",
            checks: [
              {
                id: 'liquidity',
                name: 'l',
                status: 'fail',
                plain: 'Its biggest trading pool holds only $90k (minimum $250k).',
              },
              CHECK.verdict.checks[1],
            ],
          },
          themes: [],
        },
      }),
    })
    const s = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(s.getByText('Not basket-safe ✗')).toBeTruthy())
    expect(s.getByText("1 of 2 checks doesn't pass.")).toBeTruthy()
    expect(s.getByText('Its biggest trading pool holds only $90k (minimum $250k).')).toBeTruthy()
    expect(s.getByText('Not in any basket.')).toBeTruthy()
  })

  it('explains coins that are not on Solana, and unknown coins', async () => {
    params = { id: 'bitcoin', symbol: 'BTC' }
    stubFetch({
      '/coin/bitcoin': () => ({
        body: {
          ...CHECK,
          id: 'bitcoin',
          mint: null,
          onSolana: false,
          verdict: null,
          themes: [],
          message: "This coin isn't on Solana, so it can't go in a basket.",
        },
      }),
    })
    const s = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(s.getByText("This coin isn't on Solana, so it can't go in a basket.")).toBeTruthy())
    expect(s.getByText('There’s no Solana price chart for this coin.')).toBeTruthy()
    await cleanup()

    params = { id: 'nope' }
    stubFetch({ '/coin/nope': () => ({ status: 404, body: { error: 'We couldn\'t find the coin "nope".' } }) })
    const r = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(r.getByText('Try again')).toBeTruthy())
  })
})
