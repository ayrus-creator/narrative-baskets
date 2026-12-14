import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { GestureResponderEvent, LayoutChangeEvent, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Defs, G, Line, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg'
import { DrawIn } from '@/components/motion'
import { useSettings } from '@/components/settings-provider'
import { palette } from '@/components/theme'
import { Card, Glow, Muted, PnL, Segmented, colors, styles } from '@/components/ui'
import { api, BasketTf, CoinTf } from '@/lib/api'
import { Candle, candleLayout, candleTime, extent, indexAt, linePath, price } from '@/lib/chart-math'
import { signedPct } from '@/lib/format'

/** Price charts from CoinGecko onchain OHLCV (server GET /chart/*). Neutral styling until the design pass. */

const PRICE_H = 180
const VOL_H = 44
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

/**
 * Press and hold for a crosshair; drag to move it. Before the hold time a drag scrolls the page instead
 * (the ScrollView may take the touch back until the crosshair shows).
 */
function useCrosshair(width: number, count: number, holdMs: number) {
  const [active, setActive] = useState<number | null>(null)
  const holding = useRef(false)
  const x = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const end = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    holding.current = false
    setActive(null)
  }
  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), [])
  const handlers = {
    onStartShouldSetResponder: () => count > 0,
    onResponderGrant: (e: GestureResponderEvent) => {
      x.current = e.nativeEvent.locationX
      timer.current = setTimeout(() => {
        holding.current = true
        setActive(indexAt(x.current, width, count))
      }, holdMs)
    },
    onResponderMove: (e: GestureResponderEvent) => {
      x.current = e.nativeEvent.locationX
      if (holding.current) setActive(indexAt(x.current, width, count))
    },
    onResponderTerminationRequest: () => !holding.current,
    onResponderRelease: end,
    onResponderTerminate: end,
  }
  return { active, handlers }
}

/** Candles with volume bars below; press and hold for O/H/L/C and time. */
export function CandleChart({
  candles,
  hourly,
  holdMs = 220,
  initialWidth = 0,
}: {
  candles: Candle[]
  hourly: boolean
  holdMs?: number
  initialWidth?: number
}) {
  const [width, onLayout] = useWidth(initialWidth)
  const { slot, bodyW, items } = candleLayout(candles, width, PRICE_H, VOL_H)
  const { active, handlers } = useCrosshair(width, candles.length, holdMs)
  const sel = active != null ? candles[active] : undefined
  const g = active != null ? items[active] : undefined
  const last = candles.at(-1)!

  return (
    <View style={{ gap: 6 }}>
      <View style={{ minHeight: 36 }} testID="chart-readout">
        {sel ? (
          <>
            <Text style={styles.muted}>{candleTime(sel.t, hourly)}</Text>
            <Text style={[styles.body, { fontVariant: ['tabular-nums'] }]}>
              O {price(sel.o)} H {price(sel.h)} L {price(sel.l)} C {price(sel.c)}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.muted}>Press and hold the chart for details</Text>
            <Text style={styles.body}>
              Last {price(last.c)} · {candleTime(last.t, hourly)}
            </Text>
          </>
        )}
      </View>
      <View
        onLayout={onLayout}
        style={{ height: PRICE_H + VOL_H }}
        accessibilityLabel={`Price chart, ${candles.length} candles, last price ${price(last.c)}`}
        {...handlers}
      >
        <Glow opacity={0.3} />
        {width > 0 ? (
          <DrawIn width={width} height={PRICE_H + VOL_H} revealKey={`${candles.length}:${candles[0]!.t}`}>
            <Svg width={width} height={PRICE_H + VOL_H}>
              <Line x1={0} x2={width} y1={PRICE_H} y2={PRICE_H} stroke={colors.border} strokeWidth={1} />
              {items.map((c, i) => {
                const color = c.up ? colors.gain : colors.loss
                return (
                  <G key={i}>
                    <Line x1={c.x} x2={c.x} y1={c.wickTop} y2={c.wickBottom} stroke={color} strokeWidth={1} />
                    <Rect x={c.x - bodyW / 2} y={c.bodyY} width={bodyW} height={c.bodyH} fill={color} />
                    <Rect
                      x={c.x - bodyW / 2}
                      y={c.volY}
                      width={bodyW}
                      height={c.volH}
                      fill={color}
                      opacity={active == null || active === i ? 0.35 : 0.15}
                    />
                  </G>
                )
              })}
              {g ? (
                <>
                  <Line
                    x1={g.x}
                    x2={g.x}
                    y1={0}
                    y2={PRICE_H + VOL_H}
                    stroke={colors.text}
                    strokeWidth={1}
                    strokeDasharray="3,3"
                  />
                  <Line
                    x1={0}
                    x2={width}
                    y1={g.up ? g.bodyY : g.bodyY + g.bodyH}
                    y2={g.up ? g.bodyY : g.bodyY + g.bodyH}
                    stroke={colors.text}
                    strokeWidth={1}
                    strokeDasharray="3,3"
                  />
                  <Rect
                    x={g.x - slot / 2}
                    y={0}
                    width={slot}
                    height={PRICE_H + VOL_H}
                    fill={colors.text}
                    opacity={0.06}
                  />
                </>
              ) : null}
            </Svg>
          </DrawIn>
        ) : null}
      </View>
      <View style={styles.between}>
        <Muted>{candleTime(candles[0]!.t, hourly)}</Muted>
        <Muted>Volume</Muted>
        <Muted>{candleTime(last.t, hourly)}</Muted>
      </View>
    </View>
  )
}

const COIN_TFS = ['1d', '7d', '30d'] as const

/** The coin's candlestick chart with 1D / 7D / 30D tabs. */
export function CoinChartCard({ mint, initialWidth }: { mint: string; initialWidth?: number }) {
  useSettings() // prices follow the display currency
  const [tf, setTf] = useState<CoinTf>('1d')
  const q = useQuery({ queryKey: ['chart', 'coin', mint, tf], queryFn: () => api.coinChart(mint, tf) })
  return (
    <Card>
      <View style={styles.between}>
        <Text style={styles.h2}>Price</Text>
        {q.data?.change != null ? <PnL pct={q.data.change} /> : null}
      </View>
      <Tabs options={COIN_TFS} value={tf} onChange={setTf} />
      {q.isPending ? (
        <ChartSkeleton height={PRICE_H + VOL_H + 60} />
      ) : q.isError || !q.data.candles.length ? (
        <ChartEmpty
          height={PRICE_H}
          text={q.data?.message ?? "We couldn't load the price chart right now. Pull down to try again."}
        />
      ) : (
        <CandleChart candles={q.data.candles} hourly={tf !== '30d'} initialWidth={initialWidth} />
      )}
      <Muted>Prices from the coin’s biggest trading pool (CoinGecko on-chain data).</Muted>
    </Card>
  )
}

const BASKET_TFS = ['7d', '30d'] as const

/** "This basket vs SOL": both lines start at 100. */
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
      <Text style={styles.h2}>This basket vs SOL</Text>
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
            <Text style={styles.body}>This basket</Text>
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
            What the basket at today’s weights would have done, against holding SOL.
            {left.length ? ` Left out (no price history): ${left.join(', ')}.` : ''}
          </Muted>
        </>
      )}
    </Card>
  )
}

const basketSummary = (c: { basket: number | null; sol: number | null }, tf: BasketTf) =>
  `Over ${tf === '7d' ? '7 days' : '30 days'} this basket ${c.basket == null ? 'has no data' : signedPct(c.basket)}, SOL ${c.sol == null ? 'has no data' : signedPct(c.sol)}`

const LegendDot = ({ color }: { color: string }) => (
  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
)

/** A small 7-day line of the basket for My baskets. */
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
              accessibilityLabel={`Basket over 7 days ${change == null ? '' : signedPct(change)}`}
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
