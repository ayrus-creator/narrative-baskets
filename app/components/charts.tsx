import { keepPreviousData, useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, GestureResponderEvent, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Defs, G, Line, LinearGradient as SvgGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { DrawIn } from '@/components/motion'
import { useSettings } from '@/components/settings-provider'
import { palette } from '@/components/theme'
import { Card, Glow, Muted, PnL, Segmented, colors, styles } from '@/components/ui'
import { api, BasketTf, PriceChart, PriceKind, PriceRange, type Spark } from '@/lib/api'
import {
  CandleBar,
  Domain,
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
  pointIndexAt,
  price,
  priceLine,
  yOf,
} from '@/lib/chart-math'
import { signedPct } from '@/lib/format'
import { getDisplay } from '@/lib/money'

/** Price charts: any coin from CoinGecko (GET /chart/price/:id); baskets from onchain OHLCV (GET /chart/basket). */

const LINE_H = 150

/** Width of the view, from its layout (0 until it is laid out). */
function useWidth(initial = 0): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(initial)
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))]
}

/** A pulsing grey block while a chart loads. */
export function ChartSkeleton({ height }: { height: number }) {
  const o = useSharedValue(0.45)
  useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 700 }), -1, true)
  }, [o])
  const style = useAnimatedStyle(() => ({ opacity: o.value }))
  return (
    <Animated.View
      accessibilityLabel="Loading chart"
      testID="chart-skeleton"
      style={[{ height, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' }, style]}
    />
  )
}

function ChartEmpty({ text, height }: { text: string; height: number }) {
  return (
    <View
      style={{
        height,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderStyle: 'dashed',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <Muted>{text}</Muted>
    </View>
  )
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <Segmented
      role="tab"
      options={options.map((o) => ({ value: o, label: o.toUpperCase() }))}
      value={value}
      onChange={onChange}
    />
  )
}

/** A price chart's plot: Line or Candles over five ranges, on a plain dark card (server GET /chart/price/:id). */

const PLOT_H = 200
/** Room on the right for the price labels of the grid lines. */
const AXIS_W = 56
/** Hold this long (or drag sideways) before the trace starts, so a vertical swipe still scrolls the page. */
const TRACE_HOLD_MS = 120
const TRACE_SLOP = 6

export const PRICE_RANGES: readonly { value: PriceRange; label: string }[] = [
  { value: '1d', label: '1D' },
  { value: '7d', label: '7D' },
  { value: '1m', label: '1M' },
  { value: '3m', label: '3M' },
  { value: '1y', label: '1Y' },
]
const KINDS: readonly { value: PriceKind; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'candles', label: 'Candles' },
]

/** Plain dark card behind the chart: no space, stars, ring or gradient. */
const CHART_CARD = '#0B0405'
const GRID = 'rgba(255,255,255,0.06)'

/** Price labels for the grid: in the display currency, compact past 100k so they fit the axis. */
function axisLabel(usd: number): string {
  const d = getDisplay()
  return Math.abs(usd * d.rate) >= 100_000 ? compactMoney(usd) : price(usd)
}

interface Geometry {
  kind: PriceKind
  n: number
  plotW: number
  domain: Domain
  ticks: number[]
  /** x and y of each candle close or line point, for the crosshair. */
  xs: number[]
  ys: number[]
  bars: CandleBar[]
  bodyW: number
  line: string
}

/** Everything the plot and the crosshair draw, from the data and the width (pure; memoized by the card). */
export function chartGeometry(data: PriceChart, width: number, height = PLOT_H): Geometry | null {
  const plotW = Math.max(0, width - AXIS_W)
  const n = data.kind === 'candles' ? data.candles.length : data.points.length
  if (plotW <= 0 || n === 0 || (data.kind === 'line' && n < 2)) return null
  const [lo, hi] = data.kind === 'candles' ? lowHigh(data.candles, []) : lowHigh([], data.points)
  const domain = fitDomain(lo, hi)
  const ticks = gridTicks(domain, 4)
  if (data.kind === 'candles') {
    const { bars, bodyW } = candleBars(data.candles, plotW, height, domain)
    return {
      kind: 'candles',
      n,
      plotW,
      domain,
      ticks,
      bars,
      bodyW,
      line: '',
      xs: bars.map((b) => b.x),
      ys: data.candles.map((c) => yOf(c.c, domain, height)),
    }
  }
  const prices = data.points.map((x) => x.p)
  return {
    kind: 'line',
    n,
    plotW,
    domain,
    ticks,
    bars: [],
    bodyW: 0,
    line: priceLine(prices, plotW, height, domain).line,
    xs: prices.map((_, i) => lineX(i, n, plotW)),
    ys: prices.map((p) => yOf(p, domain, height)),
  }
}

/** The static drawing (grid, labels, candles or line). Memoized: tracing never re-renders it. */
const Plot = memo(function Plot({ g, width, up }: { g: Geometry; width: number; up: boolean }) {
  return (
    <Svg width={width} height={PLOT_H}>
      {g.ticks.map((v) => {
        const y = yOf(v, g.domain, PLOT_H)
        return (
          <G key={v}>
            <Line x1={0} x2={g.plotW} y1={y} y2={y} stroke={GRID} strokeWidth={1} />
            <SvgText x={width - 2} y={y + 3.5} fontSize={10} fill={palette.text2} textAnchor="end">
              {axisLabel(v)}
            </SvgText>
          </G>
        )
      })}
      {g.kind === 'candles' ? (
        g.bars.map((b, i) => {
          const color = b.up ? colors.gain : colors.loss
          return (
            <G key={i}>
              <Line x1={b.x} x2={b.x} y1={b.wickTop} y2={b.wickBottom} stroke={color} strokeWidth={1} />
              <Rect x={b.left} y={b.bodyY} width={g.bodyW} height={b.bodyH} fill={color} />
            </G>
          )
        })
      ) : (
        <Path
          d={g.line}
          stroke={up ? colors.gain : colors.loss}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          fill="none"
        />
      )}
    </Svg>
  )
})

/** The crosshair at point `i`: a vertical and a horizontal hairline and a dot on the price. */
function Crosshair({ g, i }: { g: Geometry; i: number }) {
  const x = g.xs[i]!
  const y = g.ys[i]!
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={{
          position: 'absolute',
          left: x - 0.5,
          top: 0,
          bottom: 0,
          width: 1,
          backgroundColor: 'rgba(255,255,255,0.5)',
        }}
      />
      <View
        style={{
          position: 'absolute',
          top: y - 0.5,
          left: 0,
          width: g.plotW,
          height: 1,
          backgroundColor: 'rgba(255,255,255,0.28)',
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: x - 5,
          top: y - 5,
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: palette.text,
          borderWidth: 2,
          borderColor: CHART_CARD,
        }}
      />
    </View>
  )
}

/**
 * Press and drag to trace: after a short hold, or at once when the finger moves sideways, a crosshair follows the
 * finger with a light haptic tick per point. A vertical swipe before that scrolls the page instead. Release ends
 * it. `onIndex` gets the point index, or null when the trace ends.
 */
export function useTrace(g: Geometry | null, onIndex: (i: number | null) => void, holdMs = TRACE_HOLD_MS) {
  const on = useRef(false)
  const start = useRef({ x: 0, y: 0 })
  const x = useRef(0)
  const last = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const geo = useRef(g)
  const cb = useRef(onIndex)
  useEffect(() => {
    geo.current = g
    cb.current = onIndex
  }, [g, onIndex])

  return useMemo(() => {
    const at = (px: number) => {
      const gg = geo.current
      if (!gg) return
      const i = gg.kind === 'candles' ? indexAt(px, gg.plotW, gg.n) : pointIndexAt(px, gg.plotW, gg.n)
      if (i === last.current || i < 0) return
      last.current = i
      void Haptics.selectionAsync().catch(() => undefined)
      cb.current(i)
    }
    const activate = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      on.current = true
      at(x.current)
    }
    const end = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      const was = on.current
      on.current = false
      last.current = null
      if (was) cb.current(null)
    }
    return {
      onStartShouldSetResponder: () => geo.current != null,
      onResponderGrant: (e: GestureResponderEvent) => {
        const { locationX, locationY } = e.nativeEvent
        start.current = { x: locationX, y: locationY }
        x.current = locationX
        timer.current = setTimeout(activate, holdMs)
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const { locationX, locationY } = e.nativeEvent
        x.current = locationX
        if (on.current) return at(locationX)
        const dx = Math.abs(locationX - start.current.x)
        const dy = Math.abs(locationY - start.current.y)
        if (dx > TRACE_SLOP && dx > dy) activate()
      },
      // Once tracing, keep the touch; before that, let the page scroll.
      onResponderTerminationRequest: () => !on.current,
      onResponderRelease: end,
      onResponderTerminate: end,
    }
  }, [holdMs])
}

/**
 * The coin's price chart, for any CoinGecko coin: Line (default) or Candles, 1D / 7D / 1M / 3M / 1Y. Above it,
 * the price and the range's % change, and its high and low; press and drag to trace a price and its time (in the
 * display currency); release goes back to the latest. Switching range keeps the old chart, dimmed, until the new
 * one arrives, then fades it in, so nothing jumps.
 */
export function PriceChartCard({
  id,
  initialWidth = 0,
  holdMs,
}: {
  id: string
  initialWidth?: number
  holdMs?: number
}) {
  useSettings() // prices follow the display currency
  const [range, setRange] = useState<PriceRange>('1d')
  const [kind, setKind] = useState<PriceKind>('line')
  const [width, onLayout] = useWidth(initialWidth)
  const [active, setActive] = useState<number | null>(null)
  const q = useQuery({
    queryKey: ['price-chart', id, range, kind],
    queryFn: () => api.priceChart(id, range, kind),
    placeholderData: keepPreviousData,
  })
  const data = q.data
  const g = useMemo(() => (data ? chartGeometry(data, width) : null), [data, width])
  const trace = useTrace(g, setActive, holdMs)
  const switching = q.isPlaceholderData

  // Dim while the next range loads; fade back in when it lands.
  const fade = useSharedValue(1)
  useEffect(() => {
    fade.set(withTiming(switching ? 0.4 : 1, { duration: switching ? 120 : 220 }))
  }, [fade, switching, data])
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }))

  const stats = data?.stats ?? null
  const at = active != null && data && g ? pointAt(data, active) : null
  const shown = at?.p ?? stats?.last ?? null
  const change = at && stats ? at.p / stats.first - 1 : (stats?.change ?? null)
  const rangeLabel = PRICE_RANGES.find((r) => r.value === (data?.range ?? range))!.label

  return (
    <View style={chartStyles.card}>
      <View style={{ minHeight: 70, gap: 2 }} testID="chart-readout">
        <Text style={[styles.bigNumber, { fontSize: 28 }]} accessibilityLiveRegion="polite" testID="chart-price">
          {price(shown)}
        </Text>
        <View style={[styles.row, { gap: 6 }]}>
          {change != null ? <PnL pct={change} /> : null}
          <Muted>{at ? chartTime(at.t, data!.range) : stats ? rangeLabel : ''}</Muted>
        </View>
        <Muted>{stats ? `High ${price(stats.high)} · Low ${price(stats.low)}` : ' '}</Muted>
      </View>

      <View
        onLayout={onLayout}
        style={{ height: PLOT_H }}
        accessibilityLabel={
          stats ? `${rangeLabel} price chart: now ${price(stats.last)}, ${signedPct(stats.change)}` : 'Price chart'
        }
        {...trace}
      >
        {q.isPending ? (
          <ChartSkeleton height={PLOT_H} />
        ) : !g ? (
          <ChartEmpty
            height={PLOT_H}
            text={data?.message ?? "We couldn't load the price chart right now. Pull down to try again."}
          />
        ) : (
          <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
            <Plot g={g} width={width} up={(stats?.change ?? 0) >= 0} />
            {active != null && active < g.n ? <Crosshair g={g} i={active} /> : null}
          </Animated.View>
        )}
        {switching ? (
          <ActivityIndicator
            color={palette.text2}
            style={{ position: 'absolute', alignSelf: 'center', top: PLOT_H / 2 - 10 }}
          />
        ) : null}
      </View>

      <Segmented role="tab" options={PRICE_RANGES} value={range} onChange={setRange} />
      <Segmented options={KINDS} value={kind} onChange={setKind} />
      <Muted>Press and drag the chart to see a price.</Muted>
      <CoinGeckoAttribution />
    </View>
  )
}

/** The candle close or line price at index `i`, with its time. */
function pointAt(d: PriceChart, i: number): { t: number; p: number } | null {
  if (d.kind === 'candles') {
    const c = d.candles[i]
    return c ? { t: c.t, p: c.c } : null
  }
  return d.points[i] ?? null
}

const chartStyles = StyleSheet.create({
  card: {
    backgroundColor: CHART_CARD,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 12,
    overflow: 'hidden',
  },
})

const BASKET_TFS = ['7d', '30d'] as const

/** "This orbit vs SOL": both lines start at 100. */
export function BasketVsSolCard({ categoryId, initialWidth }: { categoryId: string; initialWidth?: number }) {
  const [tf, setTf] = useState<BasketTf>('7d')
  const [width, onLayout] = useWidth(initialWidth)
  const q = useQuery({ queryKey: ['chart', 'basket', categoryId, tf], queryFn: () => api.basketChart(categoryId, tf) })
  const points = q.data?.points ?? []
  const basket = points.map((p) => p.basket)
  const sol = points.map((p) => p.sol)
  const [min, max] = extent(basket, sol)
  const left = q.data?.coins.filter((c) => !c.included).map((c) => c.symbol) ?? []
  return (
    <Card>
      <Text style={styles.h2}>This orbit vs SOL</Text>
      <Tabs options={BASKET_TFS} value={tf} onChange={setTf} />
      {q.isPending ? (
        <ChartSkeleton height={LINE_H + 24} />
      ) : q.isError || points.length < 2 ? (
        <ChartEmpty
          height={LINE_H}
          text={q.data?.message ?? "We couldn't load this chart right now. Pull down to try again."}
        />
      ) : (
        <>
          <View style={styles.row}>
            <LegendDot color={palette.crimson2} />
            <Text style={styles.body}>This orbit</Text>
            <PnL pct={q.data.change.basket} />
            <LegendDot color={colors.muted} />
            <Text style={styles.body}>SOL</Text>
            <PnL pct={q.data.change.sol} />
          </View>
          <View onLayout={onLayout} style={{ height: LINE_H }} accessibilityLabel={basketSummary(q.data.change, tf)}>
            <Glow opacity={0.35} />
            {width > 0 ? (
              <DrawIn width={width} height={LINE_H} revealKey={tf}>
                <Svg width={width} height={LINE_H}>
                  <Path
                    d={linePath(sol, width, LINE_H, min, max)}
                    stroke={colors.muted}
                    strokeWidth={1.5}
                    strokeDasharray="4,3"
                    fill="none"
                  />
                  <Defs>
                    <SvgGradient id="basketLine" x1="0" y1="0" x2="1" y2="0">
                      <Stop offset="0" stopColor={palette.crimson} />
                      <Stop offset="1" stopColor={palette.crimson2} />
                    </SvgGradient>
                  </Defs>
                  <Path
                    d={linePath(basket, width, LINE_H, min, max)}
                    stroke="url(#basketLine)"
                    strokeWidth={2.5}
                    fill="none"
                  />
                </Svg>
              </DrawIn>
            ) : null}
          </View>
          <Muted>
            What this orbit at today’s weights would have done, against holding SOL.
            {left.length ? ` Left out (no price history): ${left.join(', ')}.` : ''}
          </Muted>
        </>
      )}
    </Card>
  )
}

const basketSummary = (c: { basket: number | null; sol: number | null }, tf: BasketTf) =>
  `Over ${tf === '7d' ? '7 days' : '30 days'} this orbit ${c.basket == null ? 'has no data' : signedPct(c.basket)}, SOL ${c.sol == null ? 'has no data' : signedPct(c.sol)}`

const LegendDot = ({ color }: { color: string }) => (
  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
)

/** A small 7-day line of the basket for My baskets. */
/**
 * A precomputed sparkline (from the theme list): one memoized SVG path, no request and no maths per render, no
 * draw-in animation (it sits in scrolling lists).
 */
export const SparkLine = memo(function SparkLine({ spark }: { spark: Spark }) {
  const [width, onLayout] = useWidth()
  const d = useMemo(() => {
    if (width <= 0 || spark.v.length < 2) return ''
    const h = 32
    const step = width / (spark.v.length - 1)
    return spark.v
      .map((y, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${(1.5 + (1 - y) * (h - 3)).toFixed(1)}`)
      .join('')
  }, [spark, width])
  const color = spark.change == null ? colors.muted : spark.change >= 0 ? colors.gain : colors.loss
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, height: 32 }} onLayout={onLayout} testID="spark">
        {d ? (
          <Svg
            width={width}
            height={32}
            accessibilityLabel={`Orbit over 7 days ${spark.change == null ? '' : signedPct(spark.change)}`}
          >
            <Path d={d} stroke={color} strokeWidth={1.5} fill="none" />
          </Svg>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <PnL pct={spark.change} />
        <Muted>7 days</Muted>
      </View>
    </View>
  )
})

export function BasketSparkline({ categoryId, initialWidth }: { categoryId: string; initialWidth?: number }) {
  const [width, onLayout] = useWidth(initialWidth)
  const q = useQuery({
    queryKey: ['chart', 'basket', categoryId, '7d'],
    queryFn: () => api.basketChart(categoryId, '7d'),
  })
  const values = q.data?.points.map((p) => p.basket) ?? []
  const [min, max] = extent(values)
  const change = q.data?.change.basket ?? null
  const color = change == null ? colors.muted : change >= 0 ? colors.gain : colors.loss
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, height: 32 }} onLayout={onLayout}>
        {q.isPending ? (
          <ChartSkeleton height={32} />
        ) : values.length < 2 ? (
          <Muted>No 7-day price history yet.</Muted>
        ) : width > 0 ? (
          <DrawIn width={width} height={32}>
            <Svg
              width={width}
              height={32}
              accessibilityLabel={`Orbit over 7 days ${change == null ? '' : signedPct(change)}`}
            >
              <Path d={linePath(values, width, 32, min, max)} stroke={color} strokeWidth={1.5} fill="none" />
            </Svg>
          </DrawIn>
        ) : null}
      </View>
      {values.length >= 2 ? (
        <View style={{ alignItems: 'flex-end' }}>
          <PnL pct={change} />
          <Muted>7 days</Muted>
        </View>
      ) : null}
    </View>
  )
}
