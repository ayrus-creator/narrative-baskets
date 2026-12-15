import { CURRENCIES, getDisplay } from '@/lib/money'

/** Pure chart geometry and labels (no React), shared by components/charts.tsx. */

export interface Candle {
  /** unix ms */
  t: number
  o: number
  h: number
  l: number
  c: number
  /** USD */
  v: number
}

export interface CandleBar {
  /** Centre of the candle, and its body's left edge (whole pixels, so every body has the same width). */
  x: number
  left: number
  bodyY: number
  /** At least 1 px so flat candles show. */
  bodyH: number
  wickTop: number
  wickBottom: number
  up: boolean
}

/** The y-axis range: the visible prices plus `pad` (8%) of their span above and below. */
export interface Domain {
  min: number
  max: number
}

export const AXIS_PAD = 0.08

/** Fits the axis to [lo, hi] with `pad` of the span on each side; a flat range gets ±1% of the price. */
export function fitDomain(lo: number, hi: number, pad = AXIS_PAD): Domain {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1 }
  if (hi < lo) [lo, hi] = [hi, lo]
  const span = hi - lo
  const extra = span > 0 ? span * pad : Math.abs(hi) * 0.01 || 1
  return { min: lo - extra, max: hi + extra }
}

/** Price to y in a box of `height` (the domain's max at the top). */
export function yOf(p: number, d: Domain, height: number): number {
  return ((d.max - p) / (d.max - d.min || 1)) * height
}

/** Price at a y in a box of `height`. */
export function priceAtY(y: number, d: Domain, height: number): number {
  return d.max - (y / height) * (d.max - d.min)
}

/** The visible low and high: candle lows and highs, or the line's prices. */
export function lowHigh(candles: { h: number; l: number }[], points: { p: number }[]): [number, number] {
  let lo = Infinity
  let hi = -Infinity
  for (const c of candles) {
    if (c.l < lo) lo = c.l
    if (c.h > hi) hi = c.h
  }
  for (const x of points) {
    if (x.p < lo) lo = x.p
    if (x.p > hi) hi = x.p
  }
  return [lo, hi]
}

/**
 * Candles in equal slots across `width`: the body is ~62% of a slot (1-12 px, whole pixels), centred, so every
 * candle has the same width and the same gap to the next.
 */
export function candleBars(
  candles: { o: number; h: number; l: number; c: number }[],
  width: number,
  height: number,
  d: Domain,
): { slot: number; bodyW: number; bars: CandleBar[] } {
  const n = candles.length
  if (n === 0 || width <= 0) return { slot: 0, bodyW: 0, bars: [] }
  const slot = width / n
  const bodyW = Math.max(1, Math.min(12, Math.round(slot * 0.62)))
  const bars = candles.map((c, i) => {
    const x = slot * i + slot / 2
    const top = yOf(Math.max(c.o, c.c), d, height)
    const bottom = yOf(Math.min(c.o, c.c), d, height)
    return {
      x,
      left: Math.round(x - bodyW / 2),
      bodyY: top,
      bodyH: Math.max(1, bottom - top),
      wickTop: yOf(c.h, d, height),
      wickBottom: yOf(c.l, d, height),
      up: c.c >= c.o,
    }
  })
  return { slot, bodyW, bars }
}

/** x of point `i` of `n` on a line spread across `width`. */
export const lineX = (i: number, n: number, width: number) => (n < 2 ? width / 2 : (i / (n - 1)) * width)

/** Index of the line point nearest a touch at `x`. */
export function pointIndexAt(x: number, width: number, n: number): number {
  if (n <= 0 || width <= 0) return -1
  return Math.max(0, Math.min(n - 1, Math.round((x / width) * (n - 1))))
}

/** A line through `prices` spread across `width`, in the domain; plus the area under it, closed at the bottom. */
export function priceLine(prices: number[], width: number, height: number, d: Domain): { line: string; area: string } {
  const n = prices.length
  if (n < 2 || width <= 0) return { line: '', area: '' }
  let line = ''
  prices.forEach((p, i) => {
    line += `${i ? 'L' : 'M'}${lineX(i, n, width).toFixed(1)},${yOf(p, d, height).toFixed(1)}`
  })
  return { line, area: `${line}L${width.toFixed(1)},${height}L0,${height}Z` }
}

/** The "nice" step (1, 2, 2.5 or 5 x 10^k) nearest span / count: about `count` grid lines over the domain. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0) || count <= 0) return 1
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  return (f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * mag
}

/** Grid line prices inside the domain, at a nice step. */
export function gridTicks(d: Domain, count = 4): number[] {
  const step = niceStep(d.max - d.min, count)
  const out: number[] = []
  for (let v = Math.ceil(d.min / step) * step; v <= d.max + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)))
  return out
}

/** Labels for a time on a chart of this range: "14 Dec, 16:30" (1D, 7D), "14 Dec" (1M, 3M), "14 Dec 2025" (1Y). */
export function chartTime(t: number, range: '1d' | '7d' | '1m' | '3m' | '1y'): string {
  const d = new Date(t)
  if (range === '1y') return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  if (range === '1m' || range === '3m') return day
  return `${day}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

/** Index of the point under a touch at `x` (clamped to the data). */
export function indexAt(x: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return -1
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)))
}

/** SVG path through `values` (nulls break the line), scaled into width x height with shared min / max. */
export function linePath(
  values: (number | null)[],
  width: number,
  height: number,
  min: number,
  max: number,
  pad = 2,
): string {
  const n = values.length
  if (n < 2 || width <= 0) return ''
  const span = max - min || 1
  let d = ''
  let pen = false
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      pen = false
      return
    }
    const x = (i / (n - 1)) * width
    const y = pad + ((max - v) / span) * (height - 2 * pad)
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
    pen = true
  })
  return d
}

/** Min and max over several series, ignoring nulls. */
export function extent(...series: (number | null)[][]): [number, number] {
  const all = series.flat().filter((v): v is number => v != null && Number.isFinite(v))
  if (all.length === 0) return [0, 1]
  return [Math.min(...all), Math.max(...all)]
}

/** A coin price in the display currency, with enough digits for tiny prices: $1.23, $0.0001234. Not hidden. */
export function price(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return '–'
  const d = getDisplay()
  const c = CURRENCIES[d.currency]
  const n = usd * d.rate
  const abs = Math.abs(n)
  const body =
    abs >= 1000
      ? Math.round(abs).toLocaleString(c.locale)
      : abs >= 1
        ? abs.toFixed(2)
        : abs === 0
          ? '0.00'
          : smallPrice(abs)
  return `${n < 0 ? '-' : ''}${c.symbol}${body}`
}

/** 4 significant digits, trailing zeros dropped, at least 2 decimals: 0.90, 0.1101, 0.0001235. */
function smallPrice(n: number): string {
  const digits = Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(n))))
  const fixed = n.toFixed(digits).replace(/0+$/, '')
  const decimals = fixed.split('.')[1]?.length ?? 0
  return decimals < 2 ? n.toFixed(2) : fixed
}

/** Market value and volume: $1.2B, $35.4M, $820k. */
export function compactMoney(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return '–'
  const d = getDisplay()
  const sym = CURRENCIES[d.currency].symbol
  const n = usd * d.rate
  if (n >= 1e9) return `${sym}${(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${sym}${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${sym}${Math.round(n / 1e3)}k`
  return `${sym}${Math.round(n)}`
}
