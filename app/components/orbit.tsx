import { useMemo, useState } from 'react'
import { LayoutChangeEvent, Pressable, StyleProp, View, ViewStyle, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { CoinArt, coinSizeOf, thickOf } from '@/components/chrome-coin'
import { Planet, heatTurnMs } from '@/components/planet'
import type { HeatLabel } from '@/lib/api'
import { knownLogo } from '@/lib/known-coins'
import { orbitPoint, orbitPose, orbitZ, useOrbitClock } from '@/lib/orbit'

export interface MoonCoin {
  symbol: string
  image?: string | null
  /** Sizes the coin against the others in its system (log scale). */
  marketCapUsd?: number | null
}

/** The geometry of one system: centre, radii, tilt (radians) and moon size. */
export interface OrbitFrame {
  cx: number
  cy: number
  rx: number
  ry: number
  tilt: number
  size: number
  /** The planet's (largest) size; older frames derive it from the radii. */
  planet?: number
}

/**
 * A system's frame for a box: the planet is the hero (about 42% of the width), the moons ride one tidy ring close
 * around it, all in the same plane with one shared tilt. `planet` is the largest the body gets (a giant).
 */
export function frameFor(width: number, height: number, moons: number, tilt = -0.16): OrbitFrame {
  const planet = Math.min(width * 0.42, height * 0.66, 190)
  const rx = Math.min(width * 0.44, planet * 0.92)
  const ry = Math.min(height * 0.2, rx * 0.3)
  const size = planet * (moons > 6 ? 0.27 : 0.32)
  return { cx: width / 2, cy: height / 2, rx, ry, tilt, size, planet }
}

/** The planet's size in a frame. */
export const planetSize = (f: OrbitFrame) => f.planet ?? Math.min(f.ry * 2.6, f.rx * 0.95, f.size * 1.5)

/** Clock turns per loop (see useOrbitClock's `turns`): coin spins are whole multiples of 1/LANE_TURNS. */
export const LANE_TURNS = 8
/** Orbits run this much faster than the base `turnMs` of each system (hotter faster still). */
export const ORBIT_SPEEDUP = 1.8

/** Coin `i`'s own turn: a slow spin on its axis, at a slightly different rate per coin (per orbit-clock turn). */
const SPINS = [2, 2.25, 1.75, 2.5, 2.125, 1.875, 2.375, 1.625, 2.25, 2]
export const coinSpin = (i: number) => ({ k: SPINS[i % SPINS.length]!, phase: i * 1.3 })

/**
 * One coin circling the centre at `phase` along the shared clock `t`: its spot on the tilted ellipse, smaller and
 * darker behind the planet, bigger and brighter in front, stacked by depth (the planet sits at 50), and turning
 * on its own axis (face, edge, face). `scale` and `thick`: its size and edge by market cap. `onPress`: tappable.
 */
export function OrbitMoon({
  coin,
  phase,
  t,
  frame,
  index = 0,
  scale = 1,
  thick = 0.13,
  shine = true,
  depthSort = true,
  label,
  onPress,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  /** Which coin it is (its own spin rate). */
  index?: number
  scale?: number
  thick?: number
  shine?: boolean
  /** Re-stack front and back moons (needed around a planet; off for the dimmed background ring). */
  depthSort?: boolean
  label?: string
  onPress?: () => void
  /** Kept for callers; moons all move at the system's speed. */
  speed?: number
}) {
  const { cx, cy, rx, ry, tilt } = frame
  const size = frame.size * scale
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const p = orbitPose(a)
    const pt = orbitPoint(a, rx, ry, tilt)
    const transform = [{ translateX: pt.x }, { translateY: pt.y }, { scale: p.scale }]
    return depthSort ? { zIndex: orbitZ(a), opacity: p.opacity, transform } : { opacity: p.opacity, transform }
  })
  const spin = coinSpin(index)
  const art = (
    <CoinArt
      symbol={coin.symbol}
      image={coin.image ?? knownLogo(coin.symbol)}
      size={size}
      thick={thick}
      shine={shine}
      turn={{ t, k: spin.k, phase: spin.phase }}
    />
  )
  return (
    <Animated.View
      style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}
      accessibilityLabel={onPress ? undefined : label}
    >
      {onPress ? (
        <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}>
          {art}
        </Pressable>
      ) : (
        art
      )}
    </Animated.View>
  )
}

/** The planet in the middle of a frame, between the back and front moons; its surface turns with `t`. */
export function PlanetAt({
  frame,
  id,
  name,
  heat,
  temperature,
  morphFrom,
  detail = true,
  t,
}: {
  frame: OrbitFrame
  id: string
  name: string
  heat?: HeatLabel
  temperature?: number | null
  morphFrom?: number | null
  /** Surface texture and turning (off for list cards on low-end phones). */
  detail?: boolean
  t?: SharedValue<number>
}) {
  const s = planetSize(frame)
  return (
    <View style={{ position: 'absolute', left: frame.cx - s / 2, top: frame.cy - s / 2, zIndex: 50 }}>
      <Planet
        id={id}
        name={name}
        size={s}
        heat={heat}
        temperature={temperature}
        morphFrom={morphFrom}
        detail={detail}
        t={t}
        spin={2 / LANE_TURNS}
      />
    </View>
  )
}

/** A spacing of `n` phases around the orbit. */
export const phases = (n: number) => Array.from({ length: n }, (_, i) => (i / Math.max(1, n)) * Math.PI * 2)

/** A width to draw the first frame with before layout reports the real one (so a card is never blank). */
const useFirstWidth = (estimate?: number) => {
  const win = useWindowDimensions().width
  return estimate ?? Math.max(200, win - 56)
}

/**
 * A theme's planet with its coins as moons: one tidy ring, evenly spaced, in one plane, passing behind and in
 * front of the planet; each coin turns on its own axis and is sized by market cap. One shared clock on the UI
 * thread: `turnMs` is one orbit at base speed (sped up by ORBIT_SPEEDUP; hotter is faster). It holds still when
 * `paused` (a list card that isn't one of the 1-2 settled on screen), in the background, while a list scrolls,
 * and with reduce motion; a still system is always drawn, never blank. `onMoonPress`: tappable moons.
 */
export function OrbitSystem({
  id,
  name,
  moons,
  height = 120,
  max = 6,
  turnMs = 24_000,
  shine = false,
  heat,
  temperature,
  morphFrom,
  label,
  paused = false,
  detail = true,
  estimatedWidth,
  onMoonPress,
  moonLabel,
  style,
}: {
  id: string
  name: string
  heat?: HeatLabel
  /** Heat 0-100: the body (giant star to cold planet) and how fast the coins orbit. */
  temperature?: number | null
  /** Morph the body once from this temperature (the theme screen, when heat changed since the last visit). */
  morphFrom?: number | null
  moons: MoonCoin[]
  height?: number
  max?: number
  turnMs?: number
  shine?: boolean
  label?: string
  paused?: boolean
  detail?: boolean
  estimatedWidth?: number
  onMoonPress?: (i: number) => void
  /** Screen-reader label of moon `i` when moons are tappable. */
  moonLabel?: (i: number) => string
  style?: StyleProp<ViewStyle>
}) {
  const first = useFirstWidth(estimatedWidth)
  const [measured, setWidth] = useState(0)
  const width = measured || first
  const t = useOrbitClock({
    turnMs: heatTurnMs(turnMs / ORBIT_SPEEDUP, heat, temperature),
    paused,
    turns: LANE_TURNS,
  })
  const shown = useMemo(() => moons.slice(0, max), [moons, max])
  const sizes = useMemo(() => {
    const caps = shown.map((m) => m.marketCapUsd)
    return shown.map((m) => coinSizeOf(m.marketCapUsd, caps))
  }, [shown])
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const frame = frameFor(width, height, shown.length)
  const ph = phases(shown.length)
  const interactive = !!onMoonPress
  return (
    <View
      testID="orbit-system"
      onLayout={onLayout}
      style={[{ height }, style]}
      accessible={!interactive}
      accessibilityLabel={
        interactive ? undefined : (label ?? `${name}: ${shown.length} moons, ${shown.map((m) => m.symbol).join(', ')}`)
      }
    >
      <PlanetAt
        frame={frame}
        id={id}
        name={name}
        heat={heat}
        temperature={temperature}
        morphFrom={morphFrom}
        detail={detail}
        t={t}
      />
      {shown.map((m, i) => (
        <OrbitMoon
          key={`${m.symbol}${i}`}
          coin={m}
          index={i}
          phase={ph[i]!}
          t={t}
          frame={frame}
          scale={sizes[i]!}
          thick={thickOf(sizes[i]!)}
          shine={shine}
          label={moonLabel ? moonLabel(i) : `${m.symbol} moon`}
          onPress={onMoonPress ? () => onMoonPress(i) : undefined}
        />
      ))}
    </View>
  )
}
