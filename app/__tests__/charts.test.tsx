import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BasketSparkline, BasketVsSolCard, PriceChartCard, chartGeometry } from '@/components/charts'
import type { PriceChart } from '@/lib/api'
import {
  AXIS_PAD,
  candleBars,
  chartTime,
  compactMoney,
  extent,
  fitDomain,
  gridTicks,
  indexAt,
  lineX,
  linePath,
  lowHigh,
  niceStep,
  pointIndexAt,
  price,
  priceLine,
  yOf,
} from '@/lib/chart-math'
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
  it('fits the y-axis to the visible range with 8% padding', () => {
    expect(AXIS_PAD).toBe(0.08)
    const d = fitDomain(100, 200)
    expect(d.min).toBeCloseTo(92)
    expect(d.max).toBeCloseTo(208)
    // A flat range still gets room (±1%), and the order of lo / hi doesn't matter.
    expect(fitDomain(50, 50)).toEqual({ min: 49.5, max: 50.5 })
    expect(fitDomain(200, 100)).toEqual(d)
    expect(lowHigh(CANDLES, [])).toEqual([0.9, 1.5])
    expect(lowHigh([], [{ p: 3 }, { p: 1 }])).toEqual([1, 3])
  })

  it('lays out candles in equal slots: same body width, same gap, inside the box', () => {
    const d = fitDomain(0.9, 1.5)
    const { slot, bodyW, bars } = candleBars(CANDLES, 300, 200, d)
    expect(slot).toBe(100)
    expect(bodyW).toBe(12) // capped at 12 px
    expect(bars.map((b) => b.x)).toEqual([50, 150, 250])
    expect(bars.map((b) => b.left)).toEqual([44, 144, 244])
    expect(bars.map((b) => b.up)).toEqual([true, false, true])
    for (const b of bars) {
      expect(b.wickTop).toBeGreaterThan(0)
      expect(b.wickBottom).toBeLessThan(200)
      expect(b.bodyH).toBeGreaterThanOrEqual(1)
    }
    // 48 candles in 300 px: whole-pixel bodies, all the same width, evenly spaced.
    const many = Array.from({ length: 48 }, (_, i) => ({ o: 1, h: 1.2, l: 0.8, c: i % 2 ? 0.9 : 1.1 }))
    const m = candleBars(many, 300, 200, fitDomain(0.8, 1.2))
    expect(Number.isInteger(m.bodyW)).toBe(true)
    expect(m.bodyW).toBe(4)
    const gaps = m.bars.slice(1).map((b, i) => b.left - m.bars[i]!.left)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1)
    expect(candleBars([], 300, 200, d).bars).toEqual([])
  })

  it('maps a touch to a candle or a line point', () => {
    expect(indexAt(0, 300, 3)).toBe(0)
    expect(indexAt(299, 300, 3)).toBe(2)
    expect(indexAt(-20, 300, 3)).toBe(0)
    expect(indexAt(999, 300, 3)).toBe(2)
    expect(pointIndexAt(0, 300, 4)).toBe(0)
    expect(pointIndexAt(140, 300, 4)).toBe(1)
    expect(pointIndexAt(999, 300, 4)).toBe(3)
    expect(lineX(3, 4, 300)).toBe(300)
  })

  it('draws a line in the domain, and grid lines at nice steps', () => {
    expect(priceLine([1, 2], 100, 10, { min: 1, max: 2 }).line).toBe('M0.0,10.0L100.0,0.0')
    expect(priceLine([1], 100, 10, { min: 1, max: 2 }).line).toBe('')
    expect(yOf(1.5, { min: 1, max: 2 }, 100)).toBe(50)
    expect(niceStep(116, 4)).toBe(25)
    expect(gridTicks({ min: 92, max: 208 })).toEqual([100, 125, 150, 175, 200])
    expect(gridTicks({ min: 0.0921, max: 0.1179 })).toEqual([0.095, 0.1, 0.105, 0.11, 0.115])
    expect(linePath([1, null, 2], 100, 10, 1, 2, 0)).toBe('M0.0,10.0M100.0,0.0')
    expect(extent([1, null, 5], [3])).toEqual([1, 5])
  })

  it('formats prices, market values and chart times', () => {
    expect(price(1.234)).toBe('$1.23')
    expect(price(0.000123456)).toBe('$0.0001235')
    expect(price(0.9)).toBe('$0.90')
    expect(price(0.110078)).toBe('$0.1101')
    expect(price(64250.4)).toBe('$64,250')
    expect(price(null)).toBe('–')
    expect(compactMoney(2_450_000_000)).toBe('$2.5B')
    expect(compactMoney(35_400_000)).toBe('$35.4M')
    expect(chartTime(T0, '1m')).toBe('14 Dec')
    expect(chartTime(T0, '1y')).toBe('14 Dec 2026')
    expect(chartTime(T0, '1d')).toMatch(/^14 Dec, \d\d:\d\d$/)
    setDisplay({ currency: 'eur', rate: 0.5, hidden: true })
    // Market prices are public: shown in the display currency even with "hide amounts".
    expect(price(2)).toBe('€1.00')
  })

  it('shapes a chart: line points or candle closes for the crosshair, none when there is nothing to draw', () => {
    const line = chartGeometry(lineChart([1, 2, 3]), 356)!
    expect(line.kind).toBe('line')
    expect(line.plotW).toBe(300) // 56 px kept for the price labels
    expect(line.xs).toEqual([0, 150, 300])
    expect(line.ys[0]).toBeGreaterThan(line.ys[2]!) // higher price, higher on screen
    const candles = chartGeometry(candleChart(CANDLES), 356)!
    expect(candles.xs).toEqual([50, 150, 250])
    expect(candles.bars).toHaveLength(3)
    expect(chartGeometry(lineChart([1]), 356)).toBeNull()
    expect(chartGeometry(lineChart([1, 2]), 40)).toBeNull()
  })
})

const lineChart = (ps: number[], range: PriceChart['range'] = '1d'): PriceChart => ({
  id: 'bitcoin',
  range,
  kind: 'line',
  candleMs: 0,
  candles: [],
  points: ps.map((p, i) => ({ t: T0 + i * H, p })),
  stats:
    ps.length > 1
      ? {
          first: ps[0]!,
          last: ps.at(-1)!,
          high: Math.max(...ps),
          low: Math.min(...ps),
          change: ps.at(-1)! / ps[0]! - 1,
        }
      : null,
})

const candleChart = (cs: typeof CANDLES, range: PriceChart['range'] = '1d'): PriceChart => ({
  id: 'bitcoin',
  range,
  kind: 'candles',
  candleMs: H,
  candles: cs.map(({ v: _v, ...c }) => c),
  points: [],
  stats: { first: cs[0]!.o, last: cs.at(-1)!.c, high: 1.5, low: 0.9, change: cs.at(-1)!.c / cs[0]!.o - 1 },
})

/** The big price above the chart. */
const shown = (s: { getByTestId: (id: string) => { props: { children?: unknown } } }) =>
  s.getByTestId('chart-price').props.children

describe('PriceChartCard', () => {
  it('starts on a 1D line: the latest price, the range change, its high and low', async () => {
    const urls = stubFetch((u) => (u.pathname === '/chart/price/bitcoin' ? lineChart([100, 90, 120]) : undefined))
    const s = await render(withQuery(<PriceChartCard id="bitcoin" initialWidth={356} />))
    await waitFor(() => expect(shown(s)).toBe('$120.00'))
    expect(s.getByText('(+20.0%)')).toBeTruthy()
    expect(s.getByText('High $120.00 · Low $90.00')).toBeTruthy()
    expect(s.getByLabelText('1D price chart: now $120.00, +20.0%')).toBeTruthy()
    expect(urls.at(-1)).toMatch(/\/chart\/price\/bitcoin\?range=1d&kind=line$/)
  })

  it('switches range and to candles, keeping the old chart until the new one arrives', async () => {
    let release: () => void = () => undefined
    const urls = stubFetch(async (u) => {
      const range = u.searchParams.get('range') as PriceChart['range']
      if (range === '3m' && u.searchParams.get('kind') === 'line') await new Promise<void>((r) => (release = r))
      return u.searchParams.get('kind') === 'candles' ? candleChart(CANDLES, range) : lineChart([100, 120], range)
    })
    const s = await render(withQuery(<PriceChartCard id="bitcoin" initialWidth={356} />))
    await waitFor(() => expect(shown(s)).toBe('$120.00'))
    await fireEvent.press(s.getByText('3M'))
    await waitFor(() => expect(urls.at(-1)).toMatch(/range=3m&kind=line$/))
    // Still the 1D chart (dimmed) while 3M loads: no skeleton, no jump.
    expect(s.queryByTestId('chart-skeleton')).toBeNull()
    expect(shown(s)).toBe('$120.00')
    release()
    await waitFor(() => expect(s.getByLabelText(/^3M price chart/)).toBeTruthy())
    await fireEvent.press(s.getByText('Candles'))
    await waitFor(() => expect(urls.at(-1)).toMatch(/range=3m&kind=candles$/))
    await waitFor(() => expect(shown(s)).toBe('$1.40'))
    expect(s.getByText('High $1.50 · Low $0.90')).toBeTruthy()
  })

  it('traces the price and time under the finger, and goes back to the latest on release', async () => {
    stubFetch(() => lineChart([100, 90, 120]))
    const s = await render(withQuery(<PriceChartCard id="bitcoin" initialWidth={356} holdMs={0} />))
    await waitFor(() => expect(shown(s)).toBe('$120.00'))
    const chart = s.getByLabelText(/price chart: now/)
    await fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 150, locationY: 50 } })
    await waitFor(() => expect(shown(s)).toBe('$90.00'))
    expect(s.getByText('(−10.0%)')).toBeTruthy()
    expect(s.getByText(chartTime(T0 + H, '1d'))).toBeTruthy()
    await fireEvent(chart, 'responderMove', { nativeEvent: { locationX: 0, locationY: 50 } })
    expect(shown(s)).toBe('$100.00')
    // While tracing it keeps the touch; the page can't take it.
    expect(chart.props.onResponderTerminationRequest()).toBe(false)
    await fireEvent(chart, 'responderRelease', { nativeEvent: {} })
    expect(shown(s)).toBe('$120.00')
    expect(s.getByText('(+20.0%)')).toBeTruthy()
  })

  it('lets the page scroll when the finger moves up or down before the trace starts', async () => {
    stubFetch(() => lineChart([100, 90, 120]))
    const s = await render(withQuery(<PriceChartCard id="bitcoin" initialWidth={356} holdMs={10_000} />))
    await waitFor(() => expect(shown(s)).toBe('$120.00'))
    const chart = s.getByLabelText(/price chart: now/)
    await fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 150, locationY: 50 } })
    await fireEvent(chart, 'responderMove', { nativeEvent: { locationX: 152, locationY: 80 } })
    expect(chart.props.onResponderTerminationRequest()).toBe(true)
    await fireEvent(chart, 'responderTerminate', { nativeEvent: {} })
    expect(shown(s)).toBe('$120.00')
    // A sideways drag starts it at once.
    await fireEvent(chart, 'responderGrant', { nativeEvent: { locationX: 150, locationY: 50 } })
    await fireEvent(chart, 'responderMove', { nativeEvent: { locationX: 10, locationY: 52 } })
    await waitFor(() => expect(shown(s)).toBe('$100.00'))
  })

  it('shows a skeleton while loading', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const s = await render(withQuery(<PriceChartCard id="bitcoin" />))
    expect(s.getByTestId('chart-skeleton')).toBeTruthy()
  })

  it('explains a missing chart in plain words', async () => {
    stubFetch(() => ({ ...lineChart([]), message: "There's no price history for this coin yet." }))
    const s = await render(withQuery(<PriceChartCard id="bitcoin" initialWidth={356} />))
    await waitFor(() => expect(s.getByText("There's no price history for this coin yet.")).toBeTruthy())
  })

  it('says when the server is unreachable', async () => {
    stubFetch(() => undefined)
    const s = await render(withQuery(<PriceChartCard id="bitcoin" />))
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
    expect(s.getByLabelText('Over 7 days this orbit +12.0%, SOL +3.0%')).toBeTruthy()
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
