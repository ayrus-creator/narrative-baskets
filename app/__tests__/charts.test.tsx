import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BasketSparkline, BasketVsSolCard, CandleChart, CoinChartCard } from '@/components/charts'
import { candleLayout, candleTime, compactMoney, extent, indexAt, linePath, price } from '@/lib/chart-math'
import { setDisplay } from '@/lib/money'

const H = 3_600_000
const T0 = Date.UTC(2026, 11, 14, 10)
const CANDLES = [
  { t: T0, o: 1, h: 1.2, l: 0.9, c: 1.1, v: 100 },
  { t: T0 + H, o: 1.1, h: 1.3, l: 1.0, c: 1.05, v: 300 },
  { t: T0 + 2 * H, o: 1.05, h: 1.5, l: 1.05, c: 1.4, v: 200 },
]
const MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'

afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
  setDisplay({ currency: 'usd', rate: 1, hidden: false })
})

function withQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
}

function stubFetch(handler: (url: URL) => unknown | Promise<unknown>) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (u: string) => {
    urls.push(u)
    const body = await handler(new URL(u))
    return body === undefined
      ? new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
      : new Response(JSON.stringify(body), { status: 200 })
  })
  return urls
}

describe('chart math', () => {
  it('lays out candles and volume bars inside the box', () => {
    const { items, slot } = candleLayout(CANDLES, 300, 180, 40)
    expect(slot).toBe(100)
    expect(items.map((c) => c.x)).toEqual([50, 150, 250])
    expect(items.map((c) => c.up)).toEqual([true, false, true])
    for (const c of items) {
      expect(c.wickTop).toBeGreaterThanOrEqual(0)
      expect(c.wickBottom).toBeLessThanOrEqual(180)
      expect(c.bodyH).toBeGreaterThanOrEqual(1)
      expect(c.volY + c.volH).toBeCloseTo(220)
    }
    // Highest volume fills the volume area.
    expect(items[1]!.volH).toBeCloseTo(40)
    expect(candleLayout([], 300, 180, 40).items).toEqual([])
  })

  it('maps a touch to a candle and draws lines with gaps', () => {
    expect(indexAt(0, 300, 3)).toBe(0)
    expect(indexAt(299, 300, 3)).toBe(2)
    expect(indexAt(-20, 300, 3)).toBe(0)
    expect(indexAt(999, 300, 3)).toBe(2)
    expect(linePath([1, 2], 100, 10, 1, 2, 0)).toBe('M0.0,10.0L100.0,0.0')
    expect(linePath([1, null, 2], 100, 10, 1, 2, 0)).toBe('M0.0,10.0M100.0,0.0')
    expect(extent([1, null, 5], [3])).toEqual([1, 5])
  })

  it('formats prices, market values and times', () => {
    expect(price(1.234)).toBe('$1.23')
    expect(price(0.000123456)).toBe('$0.0001235')
    expect(price(0.9)).toBe('$0.90')
    expect(price(0.110078)).toBe('$0.1101')
    expect(price(64250.4)).toBe('$64,250')
    expect(price(null)).toBe('–')
    expect(compactMoney(2_450_000_000)).toBe('$2.5B')
    expect(compactMoney(35_400_000)).toBe('$35.4M')
    setDisplay({ currency: 'eur', rate: 0.5, hidden: true })
    // Market prices are public: shown in the display currency even with "hide amounts".
    expect(price(2)).toBe('€1.00')
    expect(candleTime(T0, false)).toBe('14 Dec')
  })
})

describe('CandleChart', () => {
  it('shows the last price, and O/H/L/C and time while pressed and held', async () => {
    const s = await render(<CandleChart candles={CANDLES} hourly initialWidth={300} holdMs={0} />)
    expect(s.getByText(/Press and hold the chart/)).toBeTruthy()
    expect(s.getByText(/Last \$1\.40/)).toBeTruthy()
    const chart = s.getByLabelText(/Price chart, 3 candles/)
    await fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 150 } })
    await waitFor(() => expect(s.getByText('O $1.10 H $1.30 L $1.00 C $1.05')).toBeTruthy())
    await fireEvent(chart, 'responderMove', { nativeEvent: { locationX: 10 } })
    expect(s.getByText('O $1.00 H $1.20 L $0.90 C $1.10')).toBeTruthy()
    await fireEvent(chart, 'responderRelease', { nativeEvent: {} })
    expect(s.getByText(/Press and hold the chart/)).toBeTruthy()
  })

  it('lets the page scroll if the finger moves before the hold', async () => {
    const s = await render(<CandleChart candles={CANDLES} hourly initialWidth={300} holdMs={10_000} />)
    const chart = s.getByLabelText(/Price chart/)
    await fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 150 } })
    expect(chart.props.onResponderTerminationRequest()).toBe(true)
    await fireEvent(chart, 'responderTerminate', { nativeEvent: {} })
    expect(s.getByText(/Press and hold the chart/)).toBeTruthy()
  })
})

describe('CoinChartCard', () => {
  it('loads 1D first, then the tab the user picks', async () => {
    const urls = stubFetch((u) =>
      u.pathname === `/chart/coin/${MINT}`
        ? { mint: MINT, tf: u.searchParams.get('tf'), pool: 'p', candles: CANDLES, change: 0.4 }
        : undefined,
    )
    const s = await render(withQuery(<CoinChartCard mint={MINT} initialWidth={300} />))
    await waitFor(() => expect(s.getByText(/Last \$1\.40/)).toBeTruthy())
    expect(s.getByText('(+40.0%)')).toBeTruthy()
    expect(urls.at(-1)).toMatch(/\?tf=1d$/)
    await fireEvent.press(s.getByText('30D'))
    await waitFor(() => expect(urls.at(-1)).toMatch(/\?tf=30d$/))
  })

  it('shows a skeleton while loading', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const s = await render(withQuery(<CoinChartCard mint={MINT} />))
    expect(s.getByTestId('chart-skeleton')).toBeTruthy()
  })

  it('explains a missing chart in plain words', async () => {
    stubFetch(() => ({
      mint: MINT,
      tf: '1d',
      pool: null,
      candles: [],
      change: null,
      message: "We couldn't find a trading pool for this coin.",
    }))
    const s = await render(withQuery(<CoinChartCard mint={MINT} />))
    await waitFor(() => expect(s.getByText("We couldn't find a trading pool for this coin.")).toBeTruthy())
  })

  it('says when the server is unreachable', async () => {
    stubFetch(() => undefined)
    const s = await render(withQuery(<CoinChartCard mint={MINT} />))
    await waitFor(() => expect(s.getByText(/couldn't load the price chart/)).toBeTruthy())
  })
})

const BASKET_CHART = {
  categoryId: 'meme',
  name: 'Meme',
  tf: '7d',
  points: [
    { t: T0, basket: 100, sol: 100 },
    { t: T0 + 4 * H, basket: 104, sol: 99 },
    { t: T0 + 8 * H, basket: 112, sol: 103 },
  ],
  change: { basket: 0.12, sol: 0.03 },
  coins: [
    { symbol: 'WIF', mint: MINT, weight: 0.5, included: true },
    { symbol: 'NEW', mint: 'x', weight: 0.1, included: false },
  ],
}

describe('basket charts', () => {
  it('compares the basket with SOL and names coins left out', async () => {
    const urls = stubFetch((u) => (u.pathname === '/chart/basket/meme' ? BASKET_CHART : undefined))
    const s = await render(withQuery(<BasketVsSolCard categoryId="meme" initialWidth={300} />))
    await waitFor(() => expect(s.getByText('(+12.0%)')).toBeTruthy())
    expect(s.getByText('(+3.0%)')).toBeTruthy()
    expect(s.getByText(/Left out \(no price history\): NEW/)).toBeTruthy()
    expect(s.getByLabelText('Over 7 days this basket +12.0%, SOL +3.0%')).toBeTruthy()
    await fireEvent.press(s.getByText('30D'))
    await waitFor(() => expect(urls.at(-1)).toMatch(/\?tf=30d$/))
  })

  it('shows the server message when there is not enough history', async () => {
    stubFetch(() => ({ ...BASKET_CHART, points: [], message: "Not enough price history for this basket's coins yet." }))
    const s = await render(withQuery(<BasketVsSolCard categoryId="meme" />))
    await waitFor(() => expect(s.getByText(/Not enough price history/)).toBeTruthy())
  })

  it('draws a 7-day sparkline with its change', async () => {
    const urls = stubFetch(() => BASKET_CHART)
    const s = await render(withQuery(<BasketSparkline categoryId="meme" initialWidth={200} />))
    await waitFor(() => expect(s.getByText('(+12.0%)')).toBeTruthy())
    expect(s.getByText('7 days')).toBeTruthy()
    expect(urls[0]).toMatch(/\/chart\/basket\/meme\?tf=7d$/)
  })

  it('sparkline: plain words when there is no history', async () => {
    stubFetch(() => undefined)
    const s = await render(withQuery(<BasketSparkline categoryId="meme" />))
    await waitFor(() => expect(s.getByText('No 7-day price history yet.')).toBeTruthy())
  })
})
