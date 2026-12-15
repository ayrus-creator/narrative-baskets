import {
  BlendMode,
  BlurStyle,
  Skia,
  TileMode,
  type SkCanvas,
  type SkImage,
  type SkPaint,
} from '@shopify/react-native-skia'
import { FACE_PX, EDGE_W, type CoinArtImages } from '@/lib/skia/coin-art'
import { bodyScale, coronaOf, flaresOf, giantMix, glowOf, lensOf, planetMix, sunMix } from '@/lib/heat-body'

/**
 * Per-frame drawing on the UI thread (worklets): every animated canvas records one Skia picture per frame from
 * its clock. Coins only place cached images; bodies draw a few gradients. Nothing here runs on the JS thread.
 */

/** Reusable paints (made once per canvas on the JS thread, mutated per draw on the UI thread). */
export interface Paints {
  img: SkPaint
  back: SkPaint
  spec: SkPaint
  shade: SkPaint
  bloom: SkPaint
  soft: SkPaint
  ray: SkPaint
  flare: SkPaint
  fill: SkPaint
  stroke: SkPaint
}

export function makePaints(blurSigma: number): Paints {
  const p = () => {
    const x = Skia.Paint()
    x.setAntiAlias(true)
    return x
  }
  const spec = p()
  spec.setBlendMode(BlendMode.Screen)
  const bloom = p()
  bloom.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, blurSigma, true))
  const soft = p()
  soft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, Math.max(1, blurSigma * 0.25), true))
  const ray = p()
  ray.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, Math.max(1, blurSigma * 0.12), true))
  ray.setBlendMode(BlendMode.Plus)
  const flare = p()
  flare.setStyle(1)
  flare.setStrokeCap(1)
  flare.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, Math.max(0.8, blurSigma * 0.06), true))
  const stroke = p()
  stroke.setStyle(1)
  const img = p()
  return { img, back: p(), spec, shade: p(), bloom, soft, ray, flare, fill: p(), stroke }
}

const FACE_SRC = { x: 0, y: 0, width: FACE_PX, height: FACE_PX }
const EDGE_SRC = { x: 0, y: 0, width: EDGE_W, height: FACE_PX }

/** A colour from 0..255 channels and alpha 0..1. */
export const rgba = (r: number, g: number, b: number, a: number) => {
  'worklet'
  return new Float32Array([r / 255, g / 255, b / 255, a])
}

const mix = (a: number[], b: number[], t: number) => {
  'worklet'
  return [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
}

/**
 * One coin, turning on its vertical axis by `angle`: the back disc, the reeded edge stretched across its thickness,
 * the face, a specular sweep, and depth shading (`light` < 1 behind the planet). Opaque throughout.
 */
export function drawCoin(
  canvas: SkCanvas,
  art: CoinArtImages,
  P: Paints,
  x: number,
  y: number,
  d: number,
  thick: number,
  angle: number,
  light: number,
) {
  'worklet'
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const w = Math.max(d * 0.04, d * Math.abs(c))
  const tk = d * thick * s
  const fx = x + tk / 2
  const bx = x - tk / 2
  const top = y - d / 2
  P.back.setColor(art.back)
  canvas.drawOval({ x: bx - w / 2, y: top, width: w, height: d }, P.back)
  const bw = Math.abs(tk)
  if (bw > 0.4) {
    canvas.drawImageRect(
      art.edge,
      EDGE_SRC,
      { x: Math.min(bx, fx), y: top + d * 0.02, width: bw, height: d * 0.96 },
      P.img,
    )
  }
  canvas.drawImageRect(art.face, FACE_SRC, { x: fx - w / 2, y: top, width: w, height: d }, P.img)
  // Light sweeping across the face as it turns.
  const cx = fx - s * w * 0.55
  P.spec.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: cx - w * 0.35, y: top },
      { x: cx + w * 0.35, y: top + d },
      [rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.2 + 0.45 * Math.abs(s)), rgba(255, 255, 255, 0)],
      null,
      TileMode.Clamp,
    ),
  )
  canvas.drawOval({ x: fx - w / 2, y: top, width: w, height: d }, P.spec)
  if (light < 0.999) {
    P.shade.setColor(rgba(4, 1, 6, (1 - light) * 0.75))
    canvas.drawOval({ x: bx - w / 2, y: top, width: w, height: d }, P.shade)
    if (bw > 0.4) canvas.drawRect({ x: Math.min(bx, fx), y: top + d * 0.02, width: bw, height: d * 0.96 }, P.shade)
    canvas.drawOval({ x: fx - w / 2, y: top, width: w, height: d }, P.shade)
  }
}

// Star palettes (core, mid, limb) by band, and the cold planet.
const EMBER = [
  [255, 196, 160],
  [226, 86, 44],
  [110, 20, 8],
]
const SUN = [
  [255, 255, 255],
  [255, 192, 98],
  [240, 96, 26],
]
const GIANT = [
  [255, 255, 255],
  [255, 241, 196],
  [255, 160, 54],
]

/**
 * A theme body at temperature `temp` (0-100), `D` its largest diameter, `t` the clock: a large soft bloom, corona
 * rays and flares (brightness by heat), a glowing core whose colour runs ember to sun to giant, a lens glow on a
 * giant; or, cold, a small dim grey-blue planet with craters and a frost rim. Cross-faded, no jumps.
 */
export function drawBody(canvas: SkCanvas, P: Paints, cx: number, cy: number, D: number, temp: number, t: number) {
  'worklet'
  const R = (D / 2) * bodyScale(temp)
  const pm = planetMix(temp)
  const star = 1 - pm
  if (star > 0.001) {
    const glow = glowOf(temp)
    const sm = sunMix(temp)
    const gm = giantMix(temp)
    const pal = [0, 1, 2].map((i) => mix(mix(EMBER[i]!, SUN[i]!, sm), GIANT[i]!, gm))
    const warm = mix([255, 110, 50], [255, 200, 120], sm * 0.6 + gm * 0.4)
    // Bloom: a wide soft glow, then a tighter bright one.
    P.bloom.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx, y: cy },
        R * (2.2 + 1.6 * glow),
        [rgba(warm[0]!, warm[1]!, warm[2]!, 0.55 * glow * star), rgba(warm[0]!, warm[1]!, warm[2]!, 0)],
        null,
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, R * (2.2 + 1.6 * glow), P.bloom)
    P.soft.setColor(rgba(pal[1]![0]!, pal[1]![1]!, pal[1]![2]!, 0.65 * glow * star))
    canvas.drawCircle(cx, cy, R * 1.25, P.soft)
    // Corona rays: tapered, turning slowly, each breathing on its own.
    const corona = coronaOf(temp) * star
    if (corona > 0.01) {
      const rays = Skia.PathBuilder.Make()
      const n = 18
      const spin = t * 0.08
      for (let i = 0; i < n; i++) {
        const a = spin + (i / n) * Math.PI * 2
        const len = R * (1.35 + 0.55 * corona + 0.25 * Math.sin(t * 2 + i * 1.7) + (i % 2 ? 0 : 0.3 * corona))
        const wdt = (Math.PI / n) * 0.42
        rays.moveTo(cx + Math.cos(a - wdt) * R * 0.95, cy + Math.sin(a - wdt) * R * 0.95)
        rays.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len)
        rays.lineTo(cx + Math.cos(a + wdt) * R * 0.95, cy + Math.sin(a + wdt) * R * 0.95)
        rays.close()
      }
      P.ray.setShader(
        Skia.Shader.MakeRadialGradient(
          { x: cx, y: cy },
          R * 2.3,
          [rgba(255, 236, 170, 0.95 * corona), rgba(255, 150, 60, 0.35 * corona), rgba(255, 120, 40, 0)],
          [0.35, 0.65, 1],
          TileMode.Clamp,
        ),
      )
      canvas.drawPath(rays.detach(), P.ray)
    }
    // Flares: loops rising off the limb.
    const flares = flaresOf(temp) * star
    if (flares > 0.01) {
      const f = Skia.PathBuilder.Make()
      for (let i = 0; i < 5; i++) {
        const a = i * 1.37 + t * 0.05
        const h = R * (0.3 + 0.18 * Math.sin(t * 1.5 + i))
        const p = (ang: number, rr: number) => [cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr]
        const s0 = p(a - 0.16, R * 0.98)
        const c0 = p(a - 0.05, R + h * 1.7)
        const m = p(a, R + h)
        const c1 = p(a + 0.05, R + h * 1.7)
        const s1 = p(a + 0.16, R * 0.98)
        f.moveTo(s0[0]!, s0[1]!)
        f.quadTo(c0[0]!, c0[1]!, m[0]!, m[1]!)
        f.quadTo(c1[0]!, c1[1]!, s1[0]!, s1[1]!)
      }
      P.flare.setStrokeWidth(Math.max(1.2, R * 0.08))
      P.flare.setColor(rgba(255, 190, 90, 0.9 * flares))
      canvas.drawPath(f.detach(), P.flare)
    }
    // The core.
    P.fill.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx - R * 0.25, y: cy - R * 0.3 },
        R * 1.35,
        [
          rgba(pal[0]![0]!, pal[0]![1]!, pal[0]![2]!, star),
          rgba(pal[1]![0]!, pal[1]![1]!, pal[1]![2]!, star),
          rgba(pal[2]![0]!, pal[2]![1]!, pal[2]![2]!, star),
        ],
        [0, 0.5, 1],
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, R, P.fill)
    // Granulation drifting across the surface.
    P.fill.setShader(null)
    for (let i = 0; i < 7; i++) {
      const u = ((i * 0.37 + t * 0.02) % 1) * 2 - 1
      const v = Math.sin(i * 2.1) * 0.6
      if (u * u + v * v > 0.8) continue
      P.fill.setColor(rgba(255, 255, 255, 0.1 * star))
      canvas.drawCircle(cx + u * R, cy + v * R, R * 0.12, P.fill)
    }
    // A giant's lens glow.
    const lens = lensOf(temp) * star
    if (lens > 0.01) {
      P.soft.setColor(rgba(255, 240, 210, 0.55 * lens))
      canvas.drawOval({ x: cx - R * 3, y: cy - R * 0.07, width: R * 6, height: R * 0.14 }, P.soft)
      canvas.drawOval({ x: cx - R * 0.07, y: cy - R * 1.8, width: R * 0.14, height: R * 3.6 }, P.soft)
    }
  }
  if (pm > 0.001) {
    // Cold planet: lit top-left, craters drifting with its slow turn, night side, a faint frost rim. No glow.
    P.fill.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx - R * 0.35, y: cy - R * 0.4 },
        R * 1.6,
        [rgba(183, 199, 216, pm), rgba(98, 118, 140, pm), rgba(24, 33, 43, pm)],
        [0, 0.45, 1],
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, R, P.fill)
    P.fill.setShader(null)
    canvas.save()
    canvas.clipPath(Skia.PathBuilder.Make().addCircle(cx, cy, R).detach(), 1, true)
    for (let i = 0; i < 5; i++) {
      const u = ((i * 0.29 + t * 0.012) % 1) * 2.4 - 1.2
      const v = Math.cos(i * 1.9) * 0.55
      P.fill.setColor(rgba(40, 52, 66, 0.5 * pm))
      canvas.drawCircle(cx + u * R, cy + v * R, R * (0.14 - i * 0.015), P.fill)
    }
    P.fill.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx - R * 0.45, y: cy - R * 0.5 },
        R * 2,
        [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.55 * pm)],
        [0.45, 1],
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, R, P.fill)
    P.fill.setShader(null)
    canvas.restore()
    P.stroke.setStrokeWidth(Math.max(1, R * 0.05))
    P.stroke.setColor(rgba(216, 236, 255, 0.45 * pm))
    canvas.drawCircle(cx, cy, R * 0.98, P.stroke)
  }
}

export type { SkImage }
