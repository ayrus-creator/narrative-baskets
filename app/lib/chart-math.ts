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

export interface CandleGeometry {
  x: number
  /** Body top-left y and height (at least 1 px so flat candles show). */
  bodyY: number
  bodyH: number
  wickTop: number
  wickBottom: number
  up: boolean
  volY: number
  volH: number
}

/** Maps candles into a price area of `height` and a volume area of `volHeight` below it. */
export function candleLayout(
  candles: Candle[],
  width: number,
  height: number,
  volHeight: number,
  pad = 4,
): { slot: number; bodyW: number; items: CandleGeometry[]; min: number; max: number } {
  const n = candles.length
  if (n === 0 || width <= 0) return { slot: 0, bodyW: 0, items: [], min: 0, max: 0 }
  let min = Math.min(...candles.map((c) => c.l))
  let max = Math.max(...candles.map((c) => c.h))
  if (max === min) {
    max *= 1.01
    min *= 0.99
  }
  const maxV = Math.max(...candles.map((c) => c.v), 0)
  const slot = width / n
  const bodyW = Math.max(1, Math.min(14, slot * 0.65))
  const y = (p: number) => pad + ((max - p) / (max - min)) * (height - 2 * pad)
  const items = candles.map((c, i) => {
    const top = y(Math.max(c.o, c.c))
    const bottom = y(Math.min(c.o, c.c))
    const volH = maxV > 0 ? (c.v / maxV) * volHeight : 0
    return {
      x: slot * i + slot / 2,
      bodyY: top,
      bodyH: Math.max(1, bottom - top),
      wickTop: y(c.h),
      wickBottom: y(c.l),
      up: c.c >= c.o,
      volY: height + volHeight - volH,
      volH,
    }
  })
  return { slot, bodyW, items, min, max }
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

/** "14 Dec, 16:00" for hourly charts, "14 Dec" for daily ones. */
export function candleTime(t: number, withHour: boolean): string {
  const d = new Date(t)
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return withHour ? `${day}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : day
}
