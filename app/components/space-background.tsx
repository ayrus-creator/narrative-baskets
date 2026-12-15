import { BlurStyle, Canvas, Picture, Skia, TileMode, useFont } from '@shopify/react-native-skia'
import { memo, useEffect, useMemo, useState } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { useDerivedValue, type SharedValue } from 'react-native-reanimated'
import { CanvasBoundary } from '@/components/canvas-boundary'
import { coinSizeOf, thickOf } from '@/components/chrome-coin'
import { RING_COINS_LITE, RING_MAX, ringFrame } from '@/components/coin-ring'
import { isLowEnd } from '@/lib/device'
import {
  INTRO_WORD,
  LETTER_BASELINE,
  LETTER_COLOR,
  LETTER_GLOW,
  LETTER_GLOW_ALPHA,
  LETTER_GLOW_COLOR,
  LETTER_PITCH,
  letterRingIndex,
  letterSizeAt,
  letterFlip,
} from '@/lib/intro'
import { RING_COINS } from '@/lib/known-coins'
import { orbitPoint, orbitPose } from '@/lib/orbit'
import { useCoinArts } from '@/lib/skia/coin-art'
import { drawCoin, makePaints, rgba } from '@/lib/skia/draw'

/** Deep space, top to bottom: near-black into a very dark crimson-navy. */
export const SPACE_GRADIENT = ['#010001', '#06020A', '#12040F'] as const

/** How many stars, and how they split across the three depth layers (far to near). Low-end phones get half. */
export const STAR_COUNT = 80
export const STAR_COUNT_LITE = 40
const LAYERS = [
  { count: 40, lite: 20, r: [0.5, 0.9] },
  { count: 26, lite: 13, r: [0.8, 1.3] },
  { count: 14, lite: 7, r: [1.2, 1.8] },
] as const
/** Of all the stars, only this many twinkle (opacity only, on the UI thread); the rest are drawn once, still. */
export const TWINKLERS = 10
/** One sky turn: each twinkler breathes a whole number of times per turn, so the loop is seamless. */
export const SKY_TURN_MS = 60_000
const TWINKLE = [5, 7, 9, 11, 6, 8, 10, 12, 5, 7]
/** The background ring turns slower than a foreground one. */
const RING_BG_TURN_MS = 32_000

export interface Star {
  x: number
  y: number
  r: number
  /** Resting brightness, 0–1. */
  a: number
}

/** A small seeded random (mulberry32): the same sky on every launch. */
function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The sky, by depth layer (far to near), as fractions of the screen. `lite`: half the stars. */
export function makeSky(seed = 7, lite = false): Star[][] {
  const rnd = seeded(seed)
  return LAYERS.map((l) => {
    const out: Star[] = []
    const count = lite ? l.lite : l.count
    for (let i = 0; i < count; i++) {
      out.push({ x: rnd(), y: rnd(), r: l.r[0] + (l.r[1] - l.r[0]) * rnd(), a: 0.35 + 0.6 * rnd() })
    }
    return out
  })
}

/** Splits the sky into the still stars and the TWINKLERS brightest near-layer ones that breathe. */
export function splitSky(sky: Star[][]): { still: Star[]; twinkle: Star[] } {
  const all = sky.flat()
  const twinkle = [...all].sort((p, q) => q.r - p.r || q.a - p.a).slice(0, TWINKLERS)
  const set = new Set(twinkle)
  return { still: all.filter((s) => !set.has(s)), twinkle }
}

/** How dim the ring sits behind the app (its coins darkened, never see-through), and its size in the intro. */
const RING_DARKEN = 0.55
export const INTRO_RING_SCALE = 1.18
/** One background ring turn. */
export { RING_BG_TURN_MS }

/** The cold-start intro's shared values (owned by the root layout; drawn here, driven by components/intro). */
export interface IntroValues {
  /** 0: the ring centred and full strength; 1: in its background spot. */
  pose: SharedValue<number>
  /** The ring's other coins (0 while only the letter-coins show). */
  show: SharedValue<number>
  /** The word "ORBIT" showing (1 from the first frame: it is the splash's word). */
  letters: SharedValue<number>
  /** The word growing from the splash's size (0) to the intro's (1). */
  grow: SharedValue<number>
  /** The letters flipping into coins (0..1, staggered per letter). */
  flip: SharedValue<number>
  /** The coins pulling apart onto the ring (0..1). */
  gather: SharedValue<number>
  /** 1 while the intro plays; 0 once the app has taken over. */
  active: SharedValue<number>
}

/** Where the background ring sits: its height and top. */
export const ringLayout = (width: number, height: number) => ({
  ringH: Math.min(360, Math.round(height * 0.42)),
  top: Math.round(height * 0.12),
})

const smooth = (x: number) => {
  'worklet'
  return x * x * (3 - 2 * x)
}

/** Draws the gradient, nebula and still stars once (a cached picture). */
function staticSky(width: number, height: number, still: Star[]) {
  const rec = Skia.PictureRecorder()
  const c = rec.beginRecording({ x: 0, y: 0, width, height })
  const p = Skia.Paint()
  p.setShader(
    Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 },
      { x: 0, y: height },
      SPACE_GRADIENT.map((x) => Skia.Color(x)),
      null,
      TileMode.Clamp,
    ),
  )
  c.drawRect({ x: 0, y: 0, width, height }, p)
  const neb = (x: number, y: number, r: number, col: string) => {
    const q = Skia.Paint()
    q.setShader(
      Skia.Shader.MakeRadialGradient({ x, y }, r, [Skia.Color(col), Skia.Color('#00000000')], null, TileMode.Clamp),
    )
    c.drawCircle(x, y, r, q)
  }
  neb(width * 0.85, height * 0.2, width * 0.9, '#8A0A2C38')
  neb(width * 0.05, height * 0.8, width * 0.8, '#3A0A3E33')
  const star = Skia.Paint()
  star.setAntiAlias(true)
  for (const s of still) {
    star.setColor(Skia.Color(s.r > 1.4 ? '#FFE9E6' : '#FFFFFF'))
    star.setAlphaf(s.a)
    c.drawCircle(s.x * width, s.y * height, s.r, star)
  }
  return rec.finishRecordingAsPicture()
}

/**
 * The space behind every screen: ONE Skia canvas, mounted once in the root layout. A cached picture holds the
 * gradient, the nebula and the still stars; each frame (UI thread, no JS) draws the twinkling stars and the opaque
 * metal coin ring, dimmed by darkening rather than transparency. It keeps moving while lists scroll and screens
 * change; it stops only in the background or with reduce motion. It also draws the cold-start intro: "ORBIT", each
 * letter flipping into one of the ring's coins, the coins pulling apart onto the ring, and the ring settling into
 * its spot. `onReady`: the letters' font and the ring's coin logos are in (the splash can hide).
 */
export const SpaceBackground = memo(function SpaceBackground(props: SpaceProps) {
  return (
    <CanvasBoundary name="space" fallback={<PlainSpace />} onError={() => props.onReady?.()}>
      <SpaceCanvas {...props} />
    </CanvasBoundary>
  )
})

interface SpaceProps {
  clock: SharedValue<number>
  intro?: IntroValues
  onReady?: () => void
}

/** If the space canvas ever fails: just the dark gradient. */
export function PlainSpace() {
  return (
    <View
      testID="space-fallback"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: SPACE_GRADIENT[0] }]}
    >
      <LinearGradient colors={SPACE_GRADIENT} style={StyleSheet.absoluteFill} />
    </View>
  )
}

function SpaceCanvas({ clock, intro, onReady }: SpaceProps) {
  // The real size of the canvas once laid out (edge to edge, the splash is centred on the whole screen, which the
  // window size may leave the system bars out of), so the intro's word lands exactly on the splash's.
  const win = useWindowDimensions()
  const [laid, setLaid] = useState<{ width: number; height: number } | null>(null)
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout
    if (w > 0 && h > 0 && (w !== laid?.width || h !== laid?.height)) setLaid({ width: w, height: h })
  }
  const { width, height } = laid ?? win
  const [lite] = useState(isLowEnd)
  const { ringH, top } = ringLayout(width, height)
  const sky = useMemo(() => splitSky(makeSky(7, lite)), [lite])
  const still = useMemo(() => staticSky(width, height, sky.still), [width, height, sky])
  const ring = useMemo(() => RING_COINS.slice(0, lite ? RING_COINS_LITE : RING_MAX), [lite])
  const arts = useCoinArts(ring)
  const caps = ring.map((c) => c.marketCapUsd)
  const sizes = ring.map((c) => coinSizeOf(c.marketCapUsd, caps))
  const thicks = sizes.map(thickOf)
  const frame = ringFrame(width, ringH)
  const n = ring.length
  const letterSize = Math.min(width / 6.5, 72)
  // Null until loaded (and for good if it can't load: the intro then skips the word).
  const [fontFailed, setFontFailed] = useState(false)
  const font = useFont(LETTER_FONT, letterSize, () => setFontFailed(true))
  const paints = useMemo(() => makePaints(8, lite), [lite])
  const glyph = useMemo(() => {
    const crisp = Skia.Paint()
    crisp.setAntiAlias(true)
    crisp.setColor(Skia.Color(LETTER_COLOR))
    const glow = Skia.Paint()
    glow.setAntiAlias(true)
    glow.setColor(Skia.Color(LETTER_GLOW_COLOR))
    // Relative to the letter size and scaled with it (respects the canvas transform), as on the splash.
    glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, LETTER_GLOW * letterSize, true))
    const layer = Skia.Paint()
    return { crisp, glow, layer }
  }, [letterSize])
  const letterOf = useMemo(() => {
    const m: number[] = new Array(n).fill(-1)
    for (let j = 0; j < INTRO_WORD.length; j++) m[letterRingIndex(j, n)] = j
    return m
  }, [n])
  const widths = useMemo(() => INTRO_WORD.split('').map((ch) => (font ? font.measureText(ch).width : 0)), [font])

  // Ready when the letters' font and the ring's logos are in.
  const logosIn = arts.every((a, i) => !ring[i]?.image || !!a)
  useEffect(() => {
    if ((font || fontFailed) && logosIn) onReady?.()
  }, [font, fontFailed, logosIn, onReady])

  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder()
    const c = rec.beginRecording({ x: 0, y: 0, width, height })
    const tt = clock.value
    // Twinkling stars (opacity only).
    for (let i = 0; i < sky.twinkle.length; i++) {
      const s = sky.twinkle[i]!
      const k = TWINKLE[i % TWINKLE.length]!
      paints.fill.setShader(null)
      paints.fill.setColor(rgba(255, 244, 240, s.a * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tt * k + i * 2.1)))))
      c.drawCircle(s.x * width, s.y * height, s.r * 1.1, paints.fill)
    }
    const pose = intro ? intro.pose.value : 1
    const show = intro ? intro.show.value : 1
    const playing = intro ? intro.active.value : 0
    const gather = intro ? smooth(intro.gather.value) : 1
    const flip = intro ? intro.flip.value : 1
    const lettersIn = intro ? intro.letters.value : 0
    // The word's size now: the splash's at first, growing to the intro's.
    const L = letterSizeAt(intro ? intro.grow.value : 1, letterSize)
    // The ring: centred and larger in the intro, settled and darkened behind the app.
    const scale = INTRO_RING_SCALE + (1 - INTRO_RING_SCALE) * pose
    const rcx = width / 2
    const rcy = height / 2 + (top + ringH / 2 - height / 2) * pose
    const light = 1 - RING_DARKEN * pose
    const order: number[] = []
    for (let i = 0; i < n; i++) order.push(i)
    const ph = (i: number) => (i / n) * Math.PI * 2
    order.sort((x, y) => Math.sin(tt + ph(x)) - Math.sin(tt + ph(y)))
    for (const i of order) {
      const art = arts[i]
      if (!art) continue
      const a = tt + ph(i)
      const pt = orbitPoint(a, frame.rx * scale, frame.ry * scale, frame.tilt)
      const p = orbitPose(a)
      const spin = coinSpinWorklet(i)
      const d = frame.size * sizes[i]! * p.scale * scale * 0.9
      const angle = tt * spin.k + spin.phase
      const shade = light * (0.5 + 0.5 * p.depth)
      const j = letterOf[i]!
      if (playing > 0 && j >= 0) {
        // One of the letter-coins: from its letter's spot onto the ring.
        const f = letterFlip(flip, j)
        if (f < 0.5) continue
        const lx = width / 2 + (j - (INTRO_WORD.length - 1) / 2) * L * LETTER_PITCH
        const x = lx + (rcx + pt.x - lx) * gather
        const y = height / 2 + (rcy + pt.y - height / 2) * gather
        // It turns in edge-on at the letter's height and grows to a full coin as it faces you: no jump in size.
        const faced = (f - 0.5) * 2
        const atLetter = L * (0.72 + 0.28 * smooth(faced))
        const size = atLetter * (1 - gather) + d * gather
        const turnIn = (1 - faced) * (Math.PI / 2)
        drawCoin(c, art, paints, x, y, size, thicks[i]!, turnIn + angle * gather, 1 - (1 - shade) * gather)
      } else if (show > 0.001) {
        if (show < 0.999) {
          glyph.layer.setAlphaf(show)
          c.saveLayer(glyph.layer)
        }
        drawCoin(c, art, paints, rcx + pt.x, rcy + pt.y, d, thicks[i]!, angle, shade)
        if (show < 0.999) c.restore()
      }
    }
    // The word, each letter flipping away as its coin turns in.
    if (font && lettersIn > 0.001 && playing > 0) {
      for (let j = 0; j < INTRO_WORD.length; j++) {
        const f = letterFlip(flip, j)
        if (f >= 0.5) continue
        const sx = Math.max(0.02, Math.cos(f * Math.PI))
        const lx = width / 2 + (j - (INTRO_WORD.length - 1) / 2) * L * LETTER_PITCH
        // The font is at the intro's size; scale it to the word's current size.
        const k = L / letterSize
        c.save()
        c.translate(lx, height / 2)
        c.scale(sx * k, k)
        glyph.glow.setAlphaf(LETTER_GLOW_ALPHA * lettersIn)
        glyph.crisp.setAlphaf(lettersIn)
        c.drawText(INTRO_WORD[j]!, -widths[j]! / 2, letterSize * LETTER_BASELINE, glyph.glow, font)
        c.drawText(INTRO_WORD[j]!, -widths[j]! / 2, letterSize * LETTER_BASELINE, glyph.crisp, font)
        c.restore()
      }
    }
    return rec.finishRecordingAsPicture()
  })

  return (
    <View
      testID="space-background"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      style={[StyleSheet.absoluteFill, { backgroundColor: SPACE_GRADIENT[0] }]}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={still} />
        <Picture picture={picture} />
      </Canvas>
    </View>
  )
}

const LETTER_FONT = require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf')

/** coinSpin as a worklet (the same rates as the planets' moons). */
const SPIN_K = [2, 2.25, 1.75, 2.5, 2.125, 1.875, 2.375, 1.625, 2.25, 2]
const coinSpinWorklet = (i: number) => {
  'worklet'
  return { k: SPIN_K[i % SPIN_K.length]!, phase: i * 1.3 }
}
