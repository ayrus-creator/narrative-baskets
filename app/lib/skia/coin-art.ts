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
 *  - face: polished metal in the coin's tint lit like chrome (a bright sky above a sharp dark horizon, a dim
 *    ground bounce below), brushed grain with its bow-tie sheen, a raised mirror rim with a reeded lip, an inner
 *    bevel reflecting the other way, and the logo crisp and bright in a darker well;
 *  - edge: the rim band seen side-on, a reeded cylinder lit the same way, rounded (darker) at both lips.
 * Fully opaque. Cached per coin, tint and logo. The moving light (specular sweep, hot spot) is drawn per frame.
 */
export const FACE_PX = 224
export const EDGE_W = 32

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

/** A coin's metal ramp in its tint: near-white highlights, the tint in the midtones, near-black shadows. */
export function metalRamp(a: string, b: string = a) {
  return {
    hi: shade(a, 0.86),
    lt: shade(a, 0.5),
    md: a,
    dk: shade(b, -0.6),
    vd: shade(b, -0.82),
    bounce: shade(b, 0.12),
  }
}

/**
 * Chrome lighting down a surface (0 = top, 1 = bottom): bright sky, a sharp dark horizon a little below the middle,
 * then the ground with a faint bounce. The contrast is what makes it read as polished metal, not plastic.
 */
function chrome(m: ReturnType<typeof metalRamp>, flip = false) {
  const colors = [m.hi, m.lt, m.md, m.vd, m.dk, m.bounce]
  const pos = [0, 0.3, 0.47, 0.55, 0.78, 1]
  return {
    colors: (flip ? [...colors].reverse() : colors).map((x) => Skia.Color(x)),
    pos: flip ? pos.map((x) => 1 - x).reverse() : pos,
  }
}

function drawFace(c: SkCanvas, tint: CoinTint | null, logo: SkImage | null, symbol: string) {
  const P = FACE_PX
  const r = P / 2
  const a = tint?.[0] ?? SILVER
  const b = tint?.[1] ?? a
  const m = metalRamp(a, b)
  const ring = (rr: number, width: number, p: SkPaint) => {
    p.setStyle(1)
    p.setStrokeWidth(width)
    c.drawCircle(r, r, rr, p)
  }
  const lit = (flip = false, tiltX = 0.18) => {
    const g = chrome(m, flip)
    return Skia.Shader.MakeLinearGradient(
      { x: r - r * tiltX, y: 0 },
      { x: r + r * tiltX, y: P },
      g.colors,
      g.pos,
      TileMode.Clamp,
    )
  }

  // The reeded outer lip: dark metal under everything (also what the coin's silhouette anti-aliases against).
  const lip = paint()
  lip.setColor(Skia.Color(m.vd))
  c.drawCircle(r, r, r, lip)

  // Raised mirror rim (outer) and the bevel sloping down from it (inner, reflecting the other way round).
  const rim = paint()
  rim.setShader(lit(false))
  ring(r * 0.917, r * 0.118, rim)
  const bevel = paint()
  bevel.setShader(lit(true))
  ring(r * 0.83, r * 0.06, bevel)

  // Field: brushed metal, the same sky/horizon reflection a little softer (satin inside a mirror rim).
  const field = paint()
  const satin = chrome({ ...m, hi: shade(a, 0.72), vd: shade(b, -0.62), dk: shade(b, -0.38) })
  field.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: r * 0.75, y: r * 0.2 },
      { x: r * 1.25, y: P - r * 0.2 },
      satin.colors,
      satin.pos,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r * 0.8, field)
  // Brushed: the bow-tie sheen of concentric brushing, then the fine grain itself.
  const sheen = paint()
  sheen.setShader(
    Skia.Shader.MakeSweepGradient(
      r,
      r,
      ['#FFFFFF73', '#00000047', '#FFFFFF66', '#00000047', '#FFFFFF73'].map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawCircle(r, r, r * 0.8, sheen)
  const grain = paint()
  for (let rr = r * 0.66; rr < r * 0.8; rr += 1.4) {
    grain.setColor(Skia.Color(Math.round(rr / 1.4) % 2 ? '#FFFFFF18' : '#00000022'))
    ring(rr, 0.6, grain)
  }

  // The well: a darker polished dish so the logo stands out, with its own small horizon.
  const lr = r * 0.6
  const well = paint()
  const dish = chrome({
    ...m,
    hi: shade(a, 0.35),
    lt: shade(a, 0.05),
    md: shade(b, -0.25),
    vd: shade(b, -0.7),
    dk: shade(b, -0.55),
    bounce: shade(b, -0.2),
  })
  well.setShader(
    Skia.Shader.MakeLinearGradient({ x: r, y: r - lr }, { x: r, y: r + lr }, dish.colors, dish.pos, TileMode.Clamp),
  )
  c.drawCircle(r, r, lr * 1.08, well)
  // Polished ring round the well: a bright upper arc, a dark lower one.
  const polish = paint()
  polish.setShader(lit(false, 0.5))
  ring(lr * 1.1, r * 0.04, polish)

  if (logo) {
    c.save()
    c.clipPath(Skia.PathBuilder.Make().addCircle(r, r, lr).detach(), 1, true)
    c.drawImageRectOptions(
      logo,
      { x: 0, y: 0, width: logo.width(), height: logo.height() },
      { x: r - lr, y: r - lr, width: lr * 2, height: lr * 2 },
      1,
      2,
      paint(),
    )
    // A thin glassy highlight over the top of the logo keeps it bright without washing it out.
    const gloss = paint()
    gloss.setShader(
      Skia.Shader.MakeLinearGradient(
        { x: r, y: r - lr },
        { x: r, y: r },
        ['#FFFFFF2E', '#FFFFFF00'].map((x) => Skia.Color(x)),
        null,
        TileMode.Clamp,
      ),
    )
    c.drawCircle(r, r, lr, gloss)
    c.restore()
    const edge = paint()
    edge.setColor(Skia.Color('#00000066'))
    ring(lr, 1.6, edge)
  } else {
    // The symbol, engraved: a dark cut with a lit lower lip (if the device has a font for it).
    const text = short(symbol)
    const font = symbolFont(text.length > 3 ? P * 0.17 : P * 0.21)
    if (font) {
      const w = font.measureText(text).width
      const y = r + font.getSize() * 0.36
      const lipInk = paint()
      lipInk.setColor(Skia.Color('#FFFFFF8C'))
      c.drawText(text, r - w / 2, y + 1.5, lipInk, font)
      const ink = paint()
      ink.setColor(Skia.Color(shade(b, -0.78)))
      c.drawText(text, r - w / 2, y, ink, font)
    }
  }

  // Contact shadows where the rim meets the bevel and the lip.
  const ao = paint()
  ao.setColor(Skia.Color('#00000059'))
  ring(r * 0.86, 1.1, ao)
  ring(r * 0.8, 1.2, ao)
  ring(r * 0.977, 1.2, ao)
  // The reeded lip: fine ridges all round the outside, each a dark groove beside a lit crest.
  const reed = paint()
  reed.setStrokeWidth(1.1)
  const n = 120
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    const cos = Math.cos(t)
    const sin = Math.sin(t)
    // Lit at the top-left of the circle, dim at the bottom-right.
    const light = 0.5 - 0.5 * (cos * 0.6 + sin * 0.8)
    reed.setColor(Skia.Color(i % 2 ? `rgba(255,255,255,${(0.12 + 0.4 * light).toFixed(3)})` : 'rgba(0,0,0,0.45)'))
    c.drawLine(r + cos * r * 0.978, r + sin * r * 0.978, r + cos * r * 0.998, r + sin * r * 0.998, reed)
  }
}

/**
 * The rim band seen side-on (width = across the coin's thickness, height = round the coin from top to bottom): a
 * reeded cylinder, bright where it faces the sky, a dark horizon below the middle; ridges bunch towards the top
 * and bottom as the curve turns away; both lips rounded off darker, with a thin lit line on the front one.
 */
function drawEdge(c: SkCanvas, tint: CoinTint | null) {
  const a = tint?.[0] ?? SILVER
  const b = tint?.[1] ?? a
  const m = metalRamp(a, b)
  const H = FACE_PX
  const g = chrome(m)
  const p = paint()
  p.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: 0, y: H }, g.colors, g.pos, TileMode.Clamp))
  c.drawRect({ x: 0, y: 0, width: EDGE_W, height: H }, p)
  // Reeding, foreshortened round the cylinder: evenly spaced in angle, so closer together near the top and bottom.
  const line = paint()
  const n = 46
  for (let k = 1; k < n; k++) {
    const th = (k / n) * Math.PI
    const y = (H / 2) * (1 - Math.cos(th))
    const vis = Math.sin(th)
    line.setColor(Skia.Color(`rgba(0,0,0,${(0.5 * vis).toFixed(3)})`))
    c.drawRect({ x: 0, y, width: EDGE_W, height: Math.max(0.6, 1.4 * vis) }, line)
    line.setColor(Skia.Color(`rgba(255,255,255,${(0.28 * vis).toFixed(3)})`))
    c.drawRect({ x: 0, y: y + 1.4 * vis, width: EDGE_W, height: Math.max(0.5, 1.1 * vis) }, line)
  }
  // Rounded lips: darker towards both sides of the band.
  const lips = paint()
  lips.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: EDGE_W, y: 0 },
      ['#00000099', '#00000000', '#00000000', '#000000A6'].map((x) => Skia.Color(x)),
      [0, 0.22, 0.74, 1],
      TileMode.Clamp,
    ),
  )
  c.drawRect({ x: 0, y: 0, width: EDGE_W, height: H }, lips)
  const crest = paint()
  crest.setColor(Skia.Color('#FFFFFF3D'))
  c.drawRect({ x: EDGE_W * 0.14, y: 0, width: 1.2, height: H }, crest)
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
    if (face && edge) art = { face, edge, back: Skia.Color(shade(tint?.[1] ?? tint?.[0] ?? SILVER, -0.72)) }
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
