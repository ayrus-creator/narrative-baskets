import {
  FontWeight,
  Skia,
  TileMode,
  type SkCanvas,
  type SkFont,
  type SkImage,
  type SkPaint,
  type SkTypeface,
} from '@shopify/react-native-skia'
import { useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import type { CoinTint } from '@/lib/coin-colors'
import { useCoinTints } from '@/lib/coin-colors'
import { knownLogo } from '@/lib/known-coins'

/**
 * Each coin's metal, drawn ONCE into cached Skia images (JS thread), so an animation frame only places images:
 *  - face: tinted, brushed radial metal, a bevelled rim, the logo crisp in a well (or the symbol);
 *  - edge: a reeded metal strip, stretched across the coin's thickness as it turns.
 * Fully opaque. Cached per coin, tint and logo.
 */
export const FACE_PX = 160
export const EDGE_W = 24

export interface CoinArtImages {
  face: SkImage
  edge: SkImage
  /** The rim's dark metal, for the back of the coin. */
  back: Float32Array
}

const SILVER = '#B9BDC5'

/** "#rrggbb" mixed with white (t > 0) or black (t < 0). */
export function shade(hex: string, t: number): string {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const to = t > 0 ? 255 : 0
  const k = Math.abs(t)
  return `#${n
    .map((v) =>
      Math.round(v + (to - v) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const short = (symbol: string) => symbol.replace(/^\$/, '').slice(0, 4).toUpperCase()

function paint(): SkPaint {
  const p = Skia.Paint()
  p.setAntiAlias(true)
  return p
}

/** The platform's bold sans-serif, looked up once (null if the device has none: symbols are then left off). */
let typeface: SkTypeface | null | undefined
function systemTypeface(): SkTypeface | null {
  if (typeface !== undefined) return typeface
  try {
    const family = Platform.select({ android: 'sans-serif', ios: 'Helvetica', default: 'sans-serif' })
    typeface = Skia.FontMgr.System().matchFamilyStyle(family, { weight: FontWeight.Bold }) ?? null
  } catch {
    typeface = null
  }
  return typeface
}

/**
 * A font for a coin's symbol, or null. Skia.Font needs a real Typeface on device (Skia 2.14 throws "Expected
 * Typeface but got non-object" without one), so never call it with none.
 */
export function symbolFont(size: number): SkFont | null {
  const tf = systemTypeface()
  if (!tf) return null
  try {
    return Skia.Font(tf, size)
  } catch {
    return null
  }
}

function drawFace(c: SkCanvas, tint: CoinTint | null, logo: SkImage | null, symbol: string) {
  const P = FACE_PX
  const r = P / 2
  const a = tint?.[0] ?? SILVER
  const b = tint?.[1] ?? a
  const p = paint()
  // Base metal: lit from the top-left, two-tone coins run from one colour into the other.
  p.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: P, y: P },
      [shade(a, 0.55), shade(a, 0.08), shade(b, -0.28), shade(b, 0.18)].map((x) => Skia.Color(x)),
      [0, 0.45, 0.82, 1],
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r, p)
  // Brushed metal: an anisotropic sheen (sweep) and fine concentric grain.
  const sheen = paint()
  sheen.setShader(
    Skia.Shader.MakeSweepGradient(
      r,
      r,
      ['#FFFFFF55', '#00000033', '#FFFFFF44', '#00000033', '#FFFFFF55'].map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r, sheen)
  const grain = paint()
  grain.setStyle(1)
  grain.setStrokeWidth(0.6)
  for (let rr = r * 0.2; rr < r; rr += 2.2) {
    grain.setColor(Skia.Color(rr % 4.4 < 2.2 ? '#FFFFFF14' : '#0000001A'))
    c.drawCircle(r, r, rr, grain)
  }
  // Raised rim: light top-left, dark bottom-right; then the inner bevel the other way round.
  const rim = paint()
  rim.setStyle(1)
  rim.setStrokeWidth(r * 0.12)
  rim.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: P, y: P },
      [shade(a, 0.75), shade(a, 0.1), shade(b, -0.55)].map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r * 0.94, rim)
  const bevel = paint()
  bevel.setStyle(1)
  bevel.setStrokeWidth(r * 0.04)
  bevel.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: P, y: P },
      [shade(b, -0.6), shade(a, 0.1), shade(a, 0.85)].map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r * 0.86, bevel)
  // The well and the logo, crisp (no varnish over it).
  const well = paint()
  well.setShader(
    Skia.Shader.MakeRadialGradient(
      { x: r * 0.8, y: r * 0.75 },
      r * 0.9,
      [shade(a, 0.35), shade(b, -0.2)].map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r * 0.84, well)
  const lr = r * 0.62
  if (logo) {
    c.save()
    c.clipPath(Skia.PathBuilder.Make().addCircle(r, r, lr).detach(), 1, true)
    c.drawImageRect(
      logo,
      { x: 0, y: 0, width: logo.width(), height: logo.height() },
      { x: r - lr, y: r - lr, width: lr * 2, height: lr * 2 },
      paint(),
    )
    c.restore()
    const ring = paint()
    ring.setStyle(1)
    ring.setStrokeWidth(1.5)
    ring.setColor(Skia.Color('#00000040'))
    c.drawCircle(r, r, lr, ring)
  } else {
    // The symbol, if the device has a font for it; otherwise the plain tinted face.
    const text = short(symbol)
    const font = symbolFont(text.length > 3 ? P * 0.17 : P * 0.21)
    if (font) {
      const ink = paint()
      ink.setColor(Skia.Color('#1E2026'))
      const w = font.measureText(text).width
      c.drawText(text, r - w / 2, r + font.getSize() * 0.36, ink, font)
    }
  }
}

function drawEdge(c: SkCanvas, tint: CoinTint | null) {
  const a = tint?.[0] ?? SILVER
  const b = tint?.[1] ?? a
  const p = paint()
  p.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: 0, y: FACE_PX },
      [shade(a, 0.45), shade(a, -0.15), shade(b, -0.55)].map((x) => Skia.Color(x)),
      [0, 0.45, 1],
      TileMode.Clamp,
    ),
  )
  c.drawRect({ x: 0, y: 0, width: EDGE_W, height: FACE_PX }, p)
  // Reeding: fine ridges across the edge, each a dark groove and a lit crest.
  const line = paint()
  for (let y = 1; y < FACE_PX; y += 3) {
    line.setColor(Skia.Color('#00000059'))
    c.drawRect({ x: 0, y, width: EDGE_W, height: 1 }, line)
    line.setColor(Skia.Color('#FFFFFF24'))
    c.drawRect({ x: 0, y: y + 1, width: EDGE_W, height: 1 }, line)
  }
}

function snapshot(w: number, h: number, draw: (c: SkCanvas) => void): SkImage | null {
  const surf = Skia.Surface.Make(w, h)
  if (!surf) return null
  draw(surf.getCanvas())
  surf.flush()
  const img = surf.makeImageSnapshot()
  return img.makeNonTextureImage() ?? img
}

const faces = new Map<string, CoinArtImages>()
const logos = new Map<string, SkImage | null>()
const loading = new Map<string, Promise<SkImage | null>>()

/** For tests: forget the cached typeface and coin images. */
export function resetCoinArtCache() {
  typeface = undefined
  faces.clear()
}

/** A logo as a Skia image, loaded once (null if it can't be decoded). */
export function loadLogo(url: string): Promise<SkImage | null> {
  if (logos.has(url)) return Promise.resolve(logos.get(url) ?? null)
  let p = loading.get(url)
  if (!p) {
    p = Skia.Data.fromURI(url)
      .then((d) => (d ? Skia.Image.MakeImageFromEncoded(d) : null))
      .catch(() => null)
      .then((img) => {
        logos.set(url, img)
        return img
      })
    loading.set(url, p)
  }
  return p
}

/** The simplest coin: a flat tinted circle and a flat edge (used when the full metal fails to draw). */
function plainArt(tint: CoinTint | null): CoinArtImages | null {
  try {
    const a = tint?.[0] ?? SILVER
    const fill = () => {
      const p = paint()
      p.setColor(Skia.Color(a))
      return p
    }
    const face = snapshot(FACE_PX, FACE_PX, (c) => c.drawCircle(FACE_PX / 2, FACE_PX / 2, FACE_PX / 2, fill()))
    const edge = snapshot(EDGE_W, FACE_PX, (c) => c.drawRect({ x: 0, y: 0, width: EDGE_W, height: FACE_PX }, fill()))
    if (!face || !edge) return null
    return { face, edge, back: Skia.Color(shade(a, -0.5)) }
  } catch (e) {
    console.warn('[coin-art] plain coin failed', e)
    return null
  }
}

/**
 * The coin's cached images (made now, without the logo if it hasn't loaded yet). Never throws: if the metal can't
 * be drawn, the coin is a plain tinted circle (or null, drawn as nothing, if even that fails).
 */
export function coinArt(symbol: string, tint: CoinTint | null, logoUrl: string | null): CoinArtImages | null {
  const logo = logoUrl ? (logos.get(logoUrl) ?? null) : null
  const key = `${symbol}|${tint?.join('-') ?? ''}|${logo ? logoUrl : ''}`
  const hit = faces.get(key)
  if (hit) return hit
  let art: CoinArtImages | null = null
  try {
    const face = snapshot(FACE_PX, FACE_PX, (c) => drawFace(c, tint, logo, symbol))
    const edge = snapshot(EDGE_W, FACE_PX, (c) => drawEdge(c, tint))
    if (face && edge) art = { face, edge, back: Skia.Color(shade(tint?.[1] ?? tint?.[0] ?? SILVER, -0.5)) }
  } catch (e) {
    console.warn(`[coin-art] ${symbol} failed, drawing a plain coin`, e)
  }
  art ??= plainArt(tint)
  if (art) faces.set(key, art)
  return art
}

const safeArt = (symbol: string, tint: CoinTint | null, logoUrl: string | null): CoinArtImages | null => {
  try {
    return coinArt(symbol, tint, logoUrl)
  } catch {
    return null
  }
}

/**
 * Cached metal for a list of coins: drawn at once (symbol faces), then again with each logo once it loads. Never
 * blank: a coin always has a face.
 */
export function useCoinArts(coins: readonly { symbol: string; image?: string | null }[]): (CoinArtImages | null)[] {
  const tints = useCoinTints(coins)
  const [, setLoaded] = useState(0)
  const urls = coins.map((c) => c.image ?? knownLogo(c.symbol))
  const key = urls.join(',')
  useEffect(() => {
    let live = true
    for (const u of urls) if (u && !logos.has(u)) void loadLogo(u).then(() => live && setLoaded((n) => n + 1))
    return () => {
      live = false
    }
    // `urls` is described by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const tintKey = tints.map((t) => t?.join('-') ?? '').join(',')
  const loadedKey = urls.map((u) => (u && logos.get(u) ? 1 : 0)).join('')
  return useMemo(
    () => coins.map((c, i) => safeArt(c.symbol, tints[i] ?? null, urls[i] ?? null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, tintKey, loadedKey],
  )
}

/** Loads logos ahead (the intro waits for the ring's, so its coins appear with their faces). */
export const preloadLogos = (urls: string[]) => Promise.all(urls.map(loadLogo))
