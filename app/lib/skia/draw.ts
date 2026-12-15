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
  /** The specular hot spot (Screen, like `spec`). */
  hot: SkPaint
  /** Lighter drawing on a low-end phone: no hot spot. */
  lite: boolean
  shade: SkPaint
  bloom: SkPaint
  soft: SkPaint
  ray: SkPaint
  flare: SkPaint
  fill: SkPaint
  stroke: SkPaint
}

export function makePaints(blurSigma: number, lite = false): Paints {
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
  ray.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, Math.max(0.6, blurSigma * 0.035), true))
  ray.setBlendMode(BlendMode.Plus)
  const flare = p()
  flare.setStyle(1)
  flare.setStrokeCap(1)
  flare.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, Math.max(0.8, blurSigma * 0.06), true))
  const stroke = p()
  stroke.setStyle(1)
  const img = p()
  const hot = p()
  hot.setBlendMode(BlendMode.Screen)
  return { img, back: p(), spec, hot, lite, shade: p(), bloom, soft, ray, flare, fill: p(), stroke }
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

// The key light: from the upper left, in front. Its half-vector with the viewer (0, 0, 1) for the specular.
const LX = -0.45
const LZ = 0.74
const HX = -0.24
const HZ = 0.93

const smooth = (a: number, b: number, x: number) => {
  'worklet'
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * One coin, turning on its vertical axis by `angle`, all layers on ONE centre line and the same height so nothing
 * shows a seam: the rim band (back disc, the side of the coin and the front disc as one anti-aliased outline,
 * filled with the reeded edge so it has its real thickness and shading at every angle, never a flat bar), the face
 * on top, then the moving light: a specular sweep crossing the face as it turns, a hot spot where it faces the
 * light, and the face dimming as it turns away. `light` < 1 darkens it all (behind the planet). Opaque throughout.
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
  const ac = Math.abs(c)
  const w = Math.max(d * 0.03, d * ac)
  const tk = d * thick * s
  const fx = x + tk / 2
  const bx = x - tk / 2
  const top = y - d / 2
  const bw = Math.abs(tk)
  const front = { x: fx - w / 2, y: top, width: w, height: d }
  const back = { x: bx - w / 2, y: top, width: w, height: d }
  // The visible face's normal points (nx, 0, |c|): whichever side faces the viewer.
  const nx = c >= 0 ? s : -s
  // The side of the coin facing the viewer, (±c, 0, ∓s) towards +z.
  const ex = s >= 0 ? c : -c

  // Rim band: back disc ∪ the side between the discs ∪ the front disc, one path (the face covers its own part).
  const band = Skia.PathBuilder.Make()
  band.addOval(back)
  if (bw > 0.3) band.addRect({ x: Math.min(bx, fx), y: top, width: bw, height: d })
  band.addOval(front)
  const path = band.detach()
  if (bw > 0.3) {
    canvas.save()
    canvas.clipPath(path, 1, true)
    canvas.drawImageRect(art.edge, EDGE_SRC, { x: Math.min(bx, fx) - w / 2, y: top, width: bw + w, height: d }, P.img)
    // The side darkens as it turns away from the light; it's brightest edge-on facing the key light.
    const sideLight = Math.max(0, ex * LX + ac * 0.15 + 0.55)
    P.shade.setColor(rgba(0, 0, 0, Math.min(0.6, Math.max(0, 0.62 - 0.55 * sideLight))))
    canvas.drawPath(path, P.shade)
    canvas.restore()
  } else {
    P.back.setColor(art.back)
    canvas.drawPath(path, P.back)
  }

  // The face. Nearly edge-on it's a sliver of the rim's dark metal, not a bright line.
  canvas.drawImageRectOptions(art.face, FACE_SRC, front, 1, 2, P.img)
  const facing = smooth(0.06, 0.4, ac)
  const lambert = Math.max(0, nx * LX + ac * LZ)
  P.shade.setColor(rgba(0, 0, 0, (1 - facing) * 0.55 + (1 - lambert) * 0.32))
  canvas.drawOval(front, P.shade)

  // Specular: broad sweep + sharp hot spot, peaking as the face turns through the light's half-vector.
  const nh = Math.max(0, nx * HX + ac * HZ)
  const broad = Math.pow(nh, 6)
  const sharp = Math.pow(nh, 40)
  // Where the light's reflection sits on the face: it crosses as the coin turns.
  const u = Math.max(-1.3, Math.min(1.3, (nx - HX) * 3.2))
  const sx = fx + u * w * 0.5
  const sweep = (0.18 + 0.72 * broad) * facing
  if (sweep > 0.01) {
    P.spec.setShader(
      Skia.Shader.MakeLinearGradient(
        { x: sx - w * 0.3, y: top + d * 0.1 },
        { x: sx + w * 0.3, y: top + d * 0.9 },
        [rgba(255, 255, 255, 0), rgba(255, 255, 255, sweep), rgba(255, 255, 255, 0)],
        [0.15, 0.5, 0.85],
        TileMode.Clamp,
      ),
    )
    canvas.drawOval(front, P.spec)
  }
  if (!P.lite && sharp * facing > 0.02) {
    const hr = Math.max(2, d * 0.3)
    P.hot.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: sx, y: top + d * 0.3 },
        hr,
        [rgba(255, 255, 255, 0.95 * sharp * facing), rgba(255, 255, 255, 0)],
        null,
        TileMode.Clamp,
      ),
    )
    canvas.save()
    canvas.clipPath(path, 1, true)
    canvas.drawCircle(sx, top + d * 0.3, hr, P.hot)
    canvas.restore()
  }

  if (light < 0.999) {
    P.shade.setColor(rgba(4, 1, 6, (1 - light) * 0.75))
    canvas.drawPath(path, P.shade)
  }
}

// Star palettes (core, mid, limb) by band, and the cold planet.
const EMBER = [
  [255, 196, 160],
  [226, 86, 44],
  [110, 20, 8],
]
const SUN = [
  [255, 255, 250],
  [255, 224, 140],
  [255, 156, 52],
]
const GIANT = [
  [255, 255, 255],
  [255, 252, 238],
  [255, 222, 150],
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
    // Halo colour: yellow-white for a sun or giant (never a dim orange, which reads brown on dark space).
    const warm = mix([255, 150, 80], mix([255, 222, 150], [255, 246, 226], gm), sm)
    // Bloom: compact and bright, falling off fast (a wide faint halo is what looked muddy).
    const bloomR = R * (1.55 + 1.1 * glow)
    P.bloom.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx, y: cy },
        bloomR,
        [
          rgba(warm[0]!, warm[1]!, warm[2]!, (0.7 + 0.3 * gm) * glow * star),
          rgba(warm[0]!, warm[1]!, warm[2]!, 0.22 * glow * star),
          rgba(warm[0]!, warm[1]!, warm[2]!, 0),
        ],
        [0.3, 0.6, 1],
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, bloomR, P.bloom)
    // A giant's extra white glare, wide and bright.
    if (gm > 0.01) {
      P.bloom.setShader(
        Skia.Shader.MakeRadialGradient(
          { x: cx, y: cy },
          R * 3.2,
          [rgba(255, 255, 255, 0.55 * gm * star), rgba(240, 246, 255, 0.12 * gm * star), rgba(255, 255, 255, 0)],
          [0.25, 0.55, 1],
          TileMode.Clamp,
        ),
      )
      canvas.drawCircle(cx, cy, R * 3.2, P.bloom)
    }
    // Corona: two crisp sets of tapered rays turning opposite ways, each ray breathing on its own; bright at the
    // limb, fading to nothing at the tip, added on (Plus) so they glow instead of darkening.
    const corona = coronaOf(temp) * star
    if (corona > 0.01) {
      const rayTone = mix([255, 214, 140], [255, 250, 230], 0.5 * sm + 0.5 * gm)
      for (let layer = 0; layer < 2; layer++) {
        const rays = Skia.PathBuilder.Make()
        const n = layer ? 14 : 18
        const spin = layer ? -t * 0.06 + 0.11 : t * 0.09
        const reach = layer ? 0.55 : 1
        for (let i = 0; i < n; i++) {
          const a = spin + (i / n) * Math.PI * 2
          const breathe = 0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.7 + layer * 2.1)
          const len =
            R * (1.12 + reach * (0.45 + 0.75 * corona) * (0.55 + 0.45 * breathe) + (i % 3 ? 0 : 0.25 * corona))
          const wdt = (Math.PI / n) * (layer ? 0.32 : 0.26)
          rays.moveTo(cx + Math.cos(a - wdt) * R * 0.92, cy + Math.sin(a - wdt) * R * 0.92)
          rays.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len)
          rays.lineTo(cx + Math.cos(a + wdt) * R * 0.92, cy + Math.sin(a + wdt) * R * 0.92)
          rays.close()
        }
        const reachR = R * (1.12 + reach * 1.45)
        P.ray.setShader(
          Skia.Shader.MakeRadialGradient(
            { x: cx, y: cy },
            reachR,
            [
              rgba(255, 255, 245, (layer ? 0.7 : 1) * corona),
              rgba(rayTone[0]!, rayTone[1]!, rayTone[2]!, (layer ? 0.45 : 0.75) * corona),
              rgba(rayTone[0]!, rayTone[1]!, rayTone[2]!, 0),
            ],
            [R / reachR, (R / reachR + 1) / 2, 1],
            TileMode.Clamp,
          ),
        )
        canvas.drawPath(rays.detach(), P.ray)
      }
      // A bright, sharp limb the rays grow from.
      P.stroke.setStrokeWidth(Math.max(1, R * 0.06))
      P.stroke.setColor(rgba(255, 248, 226, 0.75 * corona))
      canvas.drawCircle(cx, cy, R * 1.01, P.stroke)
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
      P.flare.setColor(rgba(255, 226, 150, 0.95 * flares))
      canvas.drawPath(f.detach(), P.flare)
    }
    // The core: white-hot in the middle, its colour towards the limb.
    P.fill.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx - R * 0.18, y: cy - R * 0.22 },
        R * 1.3,
        [
          rgba(pal[0]![0]!, pal[0]![1]!, pal[0]![2]!, star),
          rgba(pal[1]![0]!, pal[1]![1]!, pal[1]![2]!, star),
          rgba(pal[2]![0]!, pal[2]![1]!, pal[2]![2]!, star),
        ],
        [0.18 + 0.12 * sm + 0.3 * gm, 0.66, 1],
        TileMode.Clamp,
      ),
    )
    canvas.drawCircle(cx, cy, R, P.fill)
    P.fill.setShader(
      Skia.Shader.MakeRadialGradient(
        { x: cx - R * 0.1, y: cy - R * 0.12 },
        R * 0.85,
        [rgba(255, 255, 255, (0.38 * sm + 0.5 * gm) * star), rgba(255, 255, 255, 0)],
        null,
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
      P.soft.setColor(rgba(255, 248, 232, 0.85 * lens))
      canvas.drawOval({ x: cx - R * 3.4, y: cy - R * 0.06, width: R * 6.8, height: R * 0.12 }, P.soft)
      canvas.drawOval({ x: cx - R * 0.06, y: cy - R * 2.1, width: R * 0.12, height: R * 4.2 }, P.soft)
      // Sharp diagonal glints, turning slowly.
      P.flare.setStrokeWidth(Math.max(1, R * 0.035))
      P.flare.setColor(rgba(255, 255, 255, 0.75 * lens))
      const g = Skia.PathBuilder.Make()
      for (let i = 0; i < 2; i++) {
        const a = Math.PI / 4 + i * (Math.PI / 2) + t * 0.03
        g.moveTo(cx - Math.cos(a) * R * 1.9, cy - Math.sin(a) * R * 1.9)
        g.lineTo(cx + Math.cos(a) * R * 1.9, cy + Math.sin(a) * R * 1.9)
      }
      canvas.drawPath(g.detach(), P.flare)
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
