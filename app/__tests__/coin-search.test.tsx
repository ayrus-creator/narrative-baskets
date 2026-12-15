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

import CoinScreen, { NOT_ON_SOLANA } from '@/app/coin/[id]'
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

/** A /search page as the server sends it. */
const page = (results: unknown[], o: { page?: number; total?: number; hasMore?: boolean } = {}) => ({
  query: 'wif',
  results,
  page: o.page ?? 1,
  perPage: 25,
  total: o.total ?? results.length,
  hasMore: o.hasMore ?? false,
})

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
  it('searches once the typing pauses; coins on any chain open, those off Solana are marked', async () => {
    const urls = stubFetch({ '/search': () => ({ body: page(RESULTS) }) })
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
    expect(s.getByText('#1 · BTC · not on Solana')).toBeTruthy()
    expect(s.getByText('#90 · WIF')).toBeTruthy()
    // Any CoinGecko coin opens (price and chart only when it isn't on Solana).
    await fireEvent.press(s.getByLabelText('Bitcoin (BTC), not on Solana'))
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith({
        pathname: '/coin/[id]',
        params: { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
      }),
    )
    expect(s.queryByText('Show more')).toBeNull()
  })

  it('shows 25 at a time and loads the next page on "Show more"', async () => {
    const many = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...RESULTS[1]!,
        id: `coin-${from + i}`,
        name: `Coin ${from + i}`,
        symbol: `C${from + i}`,
        marketCapRank: from + i,
      }))
    const urls = stubFetch({
      '/search': (u) =>
        u.searchParams.get('page') === '2'
          ? { body: page(many(26, 3), { page: 2, total: 28, hasMore: false }) }
          : { body: page(many(1, 25), { total: 28, hasMore: true }) },
    })
    const s = await render(withQuery(<CoinSearch debounceMs={0} />))
    await fireEvent.changeText(s.getByLabelText('Search any coin'), 'coin')
    await waitFor(() => expect(s.getByText('Coin 25')).toBeTruthy())
    expect(s.queryByText('Coin 26')).toBeNull()
    await fireEvent.press(s.getByText('Show more'))
    await waitFor(() => expect(s.getByText('Coin 28')).toBeTruthy())
    expect(s.getByText('Coin 1')).toBeTruthy()
    expect(urls.at(-1)).toMatch(/\/search\?q=coin&page=2$/)
    expect(s.queryByText('Show more')).toBeNull()
  })

  it('says plainly when search is busy', async () => {
    stubFetch({
      '/search': () => ({ status: 503, body: { error: 'Search is busy right now.', code: 'search_busy' } }),
    })
    const s = await render(withQuery(<CoinSearch debounceMs={0} />))
    await fireEvent.changeText(s.getByLabelText('Search any coin'), 'wif')
    await waitFor(() => expect(s.getByText('Search is busy right now. Try again in a few seconds.')).toBeTruthy())
  })

  it('opens a coin, saves it as a recent search, and can clear the list', async () => {
    stubFetch({ '/search': () => ({ body: page(RESULTS) }) })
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
    stubFetch({ '/search': () => ({ body: page([]) }) })
    const s = await render(withQuery(<CoinSearch debounceMs={0} />))
    await fireEvent.changeText(s.getByLabelText('Search any coin'), 'zzzz')
    await waitFor(() => expect(s.getByText('No coins match “zzzz”.')).toBeTruthy())
  })
})

const EMPTY_CHART = {
  range: '1d',
  kind: 'line',
  candleMs: 0,
  candles: [],
  points: [],
  stats: null,
  message: 'No history.',
}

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
      '/chart/price/dogwifcoin': () => ({ body: { ...EMPTY_CHART, id: 'dogwifcoin' } }),
    })
    const s = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(s.getByText('Orbit-safe ✓')).toBeTruthy())
    expect(s.getByText('$0.1101')).toBeTruthy()
    expect(s.getByText('(−11.7%)')).toBeTruthy()
    expect(s.getByText('(+20.0%)')).toBeTruthy()
    expect(s.getByText('Market value $110.0M')).toBeTruthy()
    expect(s.getByText('Traded in 24h $35.4M')).toBeTruthy()
    expect(s.getByText('Selling your share now costs 0.05%.')).toBeTruthy()
    await waitFor(() => expect(s.getByText('No history.')).toBeTruthy())
    expect(urls.some((u) => u.includes('/chart/price/dogwifcoin?range=1d&kind=line'))).toBe(true)
    await fireEvent.press(s.getByText('Solana Meme orbit ›'))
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
    await waitFor(() => expect(s.getByText('Can’t hold orbit ✗')).toBeTruthy())
    expect(s.getByText("1 of 2 checks doesn't pass.")).toBeTruthy()
    expect(s.getByText('Its biggest trading pool holds only $90k (minimum $250k).')).toBeTruthy()
    expect(s.getByText('Not in any orbit.')).toBeTruthy()
  })

  it('shows any coin off Solana with its chart and a calm note instead of the verdict; unknown coins', async () => {
    params = { id: 'bitcoin', symbol: 'BTC' }
    const urls = stubFetch({
      '/chart/price/bitcoin': () => ({ body: { ...EMPTY_CHART, id: 'bitcoin' } }),
      '/coin/bitcoin': () => ({
        body: {
          ...CHECK,
          id: 'bitcoin',
          mint: null,
          onSolana: false,
          verdict: null,
          themes: [],
          message: "Not on Solana, so it can't join an orbit. Price and chart only.",
        },
      }),
    })
    const s = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(s.getByText(NOT_ON_SOLANA)).toBeTruthy())
    expect(NOT_ON_SOLANA).toBe('Not on Solana, so it can’t join an orbit. Price and chart only.')
    expect(s.queryByText(/Orbit-safe|Can’t hold orbit ✗/)).toBeNull()
    await waitFor(() => expect(s.getByText('No history.')).toBeTruthy())
    expect(urls.some((u) => u.includes('/chart/price/bitcoin?range=1d&kind=line'))).toBe(true)
    await cleanup()

    params = { id: 'nope' }
    stubFetch({ '/coin/nope': () => ({ status: 404, body: { error: 'We couldn\'t find the coin "nope".' } }) })
    const r = await render(withQuery(<CoinScreen />))
    await waitFor(() => expect(r.getByText('Try again')).toBeTruthy())
  })
})
