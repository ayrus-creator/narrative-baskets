import { LinearGradient } from 'expo-linear-gradient'
import { memo, useMemo, useState } from 'react'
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
  { count: 40, lite: 20, r: [0.5, 0.9], drift: 3 },
  { count: 26, lite: 13, r: [0.8, 1.3], drift: 7 },
  { count: 14, lite: 7, r: [1.2, 1.8], drift: 13 },
] as const
/**
 * Twinkle groups per layer: the stars of a group breathe together, out of step with the other groups. Each group
 * is one animated view: 12 in all, 6 on low-end phones.
 */
const GROUPS = 4
const GROUPS_LITE = 2

/** Each group's twinkle, in whole cycles per sky turn (whole numbers keep the loop seamless). */
const TWINKLE = [5, 7, 9, 11]
/** One sky turn: the slow drift goes around once, the twinkles 5–11 times. */
export const SKY_TURN_MS = 60_000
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

/** The sky: for each layer, its twinkle groups of stars (fractions of the screen). `lite`: half the stars. */
export function makeSky(seed = 7, lite = false): Star[][][] {
  const rnd = seeded(seed)
  const g = lite ? GROUPS_LITE : GROUPS
  return LAYERS.map((l) => {
    const groups: Star[][] = Array.from({ length: g }, () => [])
    const count = lite ? l.lite : l.count
    for (let i = 0; i < count; i++) {
      groups[i % g]!.push({
        x: rnd(),
        y: rnd(),
        r: l.r[0] + (l.r[1] - l.r[0]) * rnd(),
        a: 0.35 + 0.6 * rnd(),
      })
    }
    return groups
  })
}

/** One twinkle group of one layer: a static SVG of a few stars, faded and drifted as a whole. */
const StarGroup = memo(function StarGroup({
  stars,
  width,
  height,
  t,
  twinkle,
  phase,
  drift,
}: {
  stars: Star[]
  width: number
  height: number
  t: SharedValue<number>
  twinkle: number
  phase: number
  drift: number
}) {
  const style = useAnimatedStyle(() => {
    const a = t.value
    return {
      opacity: 0.6 + 0.4 * Math.sin(a * twinkle + phase),
      transform: [{ translateX: Math.sin(a) * drift }, { translateY: Math.cos(a) * drift * 0.6 }],
    }
  })
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width={width} height={height}>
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
    </Animated.View>
  )
})

/**
 * ~80 stars (40 when `lite`) in three depth layers on one shared clock: 12 animated views (6 when lite), opacity
 * and translate only, all on the UI thread. It holds still while a list scrolls.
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
  const sky = useMemo(() => makeSky(7, lite), [lite])
  return (
    <View testID="starfield" pointerEvents="none" style={StyleSheet.absoluteFill}>
      {sky.map((groups, li) =>
        groups.map((stars, gi) => (
          <StarGroup
            key={`${li}-${gi}`}
            stars={stars}
            width={width}
            height={height}
            t={t}
            twinkle={TWINKLE[gi]!}
            phase={li * 1.3 + gi * 2.1}
            drift={LAYERS[li]!.drift}
          />
        )),
      )}
    </View>
  )
})

/**
 * The space behind every screen, mounted once in the root layout so it persists across tabs and pushes: the deep
 * gradient, a faint crimson nebula, the twinkling starfield, and the chrome coin ring turning slowly, dimmed so
 * text stays readable. It all stops while a list scrolls (and 400 ms after), while a buy, cash out or celebration
 * holds the rings, in the background, and with reduce motion. No blur. Memoized: no screen ever re-renders it.
 * Low-end Android gets half the stars and 7 ring coins without shine.
 */
export const SpaceBackground = memo(function SpaceBackground() {
  const { width, height } = useWindowDimensions()
  const [lite] = useState(isLowEnd)
  const ringH = Math.min(360, Math.round(height * 0.42))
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
      <CoinRing3D
        bare
        lite={lite}
        height={ringH}
        dim={0.62}
        turnMs={RING_BG_TURN_MS}
        style={{ position: 'absolute', left: 0, right: 0, top: Math.round(height * 0.12) }}
      />
    </View>
  )
})
