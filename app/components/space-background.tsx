import { LinearGradient } from 'expo-linear-gradient'
import { memo, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import { CoinRing3D } from '@/components/coin-ring'
import { Glow } from '@/components/ui'
import { isLowEnd } from '@/lib/device'
import { useOrbitClock } from '@/lib/orbit'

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
const RING_BG_TURN_MS = 48_000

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

/** The still stars: one SVG drawn once (memoized, never re-rendered or animated). */
const StillStars = memo(function StillStars({
  stars,
  width,
  height,
}: {
  stars: Star[]
  width: number
  height: number
}) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      {stars.map((s, i) => (
        <Circle
          key={i}
          cx={s.x * width}
          cy={s.y * height}
          r={s.r}
          fill={s.r > 1.4 ? '#FFE9E6' : '#FFFFFF'}
          opacity={s.a}
        />
      ))}
    </Svg>
  )
})

/** One twinkling star: a tiny round view whose opacity breathes on the shared sky clock (UI thread). */
function Twinkler({
  s,
  width,
  height,
  t,
  k,
  phase,
}: {
  s: Star
  width: number
  height: number
  t: SharedValue<number>
  k: number
  phase: number
}) {
  const style = useAnimatedStyle(() => ({ opacity: s.a * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t.value * k + phase))) }))
  const d = s.r * 2.2
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: s.x * width - d / 2,
          top: s.y * height - d / 2,
          width: d,
          height: d,
          borderRadius: d / 2,
          backgroundColor: '#FFF4F0',
        },
        style,
      ]}
    />
  )
}

/**
 * ~80 stars (40 when `lite`): all but TWINKLERS drawn once as a still layer; TWINKLERS breathe (opacity only, UI
 * thread, one shared clock). Everything holds still while a list scrolls.
 */
export const Starfield = memo(function Starfield({
  width,
  height,
  lite = false,
}: {
  width: number
  height: number
  lite?: boolean
}) {
  const t = useOrbitClock({ turnMs: SKY_TURN_MS, yieldToShows: true })
  const { still, twinkle } = useMemo(() => splitSky(makeSky(7, lite)), [lite])
  return (
    <View testID="starfield" pointerEvents="none" style={StyleSheet.absoluteFill}>
      <StillStars stars={still} width={width} height={height} />
      {twinkle.map((s, i) => (
        <Twinkler key={i} s={s} width={width} height={height} t={t} k={TWINKLE[i % TWINKLE.length]!} phase={i * 2.1} />
      ))}
    </View>
  )
})

/**
 * The space behind every screen, mounted once in the root layout so it persists across tabs and pushes: the deep
 * gradient, a faint crimson nebula, the twinkling starfield, and the chrome coin ring turning slowly, dimmed so
 * text stays readable. It all stops while a list scrolls (and 500 ms after), while a buy, cash out or celebration
 * holds the rings, in the background, and with reduce motion. No blur. Memoized: no screen ever re-renders it.
 * Low-end Android gets half the stars and 7 ring coins without shine.
 */
export const SpaceBackground = memo(function SpaceBackground({
  clock,
  intro,
}: {
  /** The ring's clock (the root layout's, shared with the intro). */
  clock?: SharedValue<number>
  /** The cold-start intro's ring pose (0 centred, 1 in its spot) and visibility. */
  intro?: IntroValues
}) {
  const { width, height } = useWindowDimensions()
  const [lite] = useState(isLowEnd)
  const { ringH } = ringLayout(width, height)
  return (
    <View
      testID="space-background"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { backgroundColor: SPACE_GRADIENT[0] }]}
    >
      <LinearGradient colors={SPACE_GRADIENT} style={StyleSheet.absoluteFill} />
      {/* Nebula: two faint crimson glows, static. */}
      <Glow color="#8A0A2C" opacity={0.22} style={{ left: '20%', right: '-35%', top: '-8%', bottom: '45%' }} />
      <Glow color="#3A0A3E" opacity={0.2} style={{ left: '-40%', right: '35%', top: '50%', bottom: '-10%' }} />
      <Starfield width={width} height={height} lite={lite} />
      <IntroRing width={width} height={height} ringH={ringH} intro={intro}>
        <CoinRing3D bare lite={lite} height={ringH} turnMs={RING_BG_TURN_MS} t={clock} />
      </IntroRing>
    </View>
  )
})

/** How dim the ring sits behind the app (0.62 = 62% dimmer), and how much bigger it is in the intro. */
const RING_DIM = 0.62
export const INTRO_RING_SCALE = 1.18
/** One background ring turn. */
export { RING_BG_TURN_MS }

export interface IntroValues {
  /** 0: centred and full strength (intro); 1: in its background spot, dimmed. */
  pose: SharedValue<number>
  /** The ring's visibility (0 while the intro's letter-coins stand in for it). */
  show: SharedValue<number>
}

/** Where the background ring sits: its height and top. */
export const ringLayout = (width: number, height: number) => ({
  ringH: Math.min(360, Math.round(height * 0.42)),
  top: Math.round(height * 0.12),
})

/**
 * The ring's spot: centred and full strength during the cold-start intro (introRingPose 0), then settled in its
 * background spot, dimmed (1). The same ring throughout, so it keeps turning behind the app.
 */
function IntroRing({
  width,
  height,
  ringH,
  intro,
  children,
}: {
  width: number
  height: number
  ringH: number
  intro?: IntroValues
  children: ReactNode
}) {
  const { top } = ringLayout(width, height)
  const centreShift = height / 2 - ringH / 2 - top
  const style = useAnimatedStyle(() => {
    const p = intro ? intro.pose.value : 1
    const show = intro ? intro.show.value : 1
    return {
      opacity: (1 - RING_DIM * p) * show,
      transform: [{ translateY: centreShift * (1 - p) }, { scale: INTRO_RING_SCALE + (1 - INTRO_RING_SCALE) * p }],
    }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, width, top, height: ringH }, style]}>
      {children}
    </Animated.View>
  )
}
