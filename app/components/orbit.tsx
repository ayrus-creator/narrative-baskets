import { useState } from 'react'
import { LayoutChangeEvent, Pressable, StyleProp, View, ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { CoinArt, ShineBand, faceDiameter } from '@/components/chrome-coin'
import { Planet, heatTurnMs } from '@/components/planet'
import type { HeatLabel } from '@/lib/api'
import { knownLogo } from '@/lib/known-coins'
import { orbitDepth, orbitPoint, orbitPose, orbitZ, useOrbitClock } from '@/lib/orbit'

export interface MoonCoin {
  symbol: string
  image?: string | null
}

/** The geometry of one system: centre, radii, tilt (radians) and moon size. */
export interface OrbitFrame {
  cx: number
  cy: number
  rx: number
  ry: number
  tilt: number
  size: number
}

/** A system's frame for a box: the orbit fills ~3/4 of the width, flattened and tilted like the coin ring. */
export function frameFor(width: number, height: number, moons: number, tilt = -0.14): OrbitFrame {
  const size = Math.min(width * 0.22, height * 0.34, 96) * (moons > 6 ? 0.85 : 1)
  return { cx: width / 2, cy: height / 2, rx: width * 0.38, ry: Math.min(height * 0.2, width * 0.12), tilt, size }
}

/** The planet's size in a frame. */
export const planetSize = (f: OrbitFrame) => Math.min(f.ry * 2.6, f.rx * 0.95, f.size * 1.5)

/**
 * Each moon's own lane in a system: a speed (whole eighths of the clock, so an 8-turn loop stays seamless), a
 * distance (a share of the orbit's radii) and a slight extra tilt. Deterministic by index.
 */
export const MOON_SPEEDS = [8, 9, 7, 10, 8, 11, 7, 9, 10, 6].map((n) => n / 8)
const MOON_DISTANCE = [1, 0.84, 1.1, 0.92, 1.04, 0.8, 1.12, 0.88, 0.96, 1.08]
const MOON_TILT = [0, 0.05, -0.04, 0.03, -0.06, 0.04, -0.02, 0.06, -0.05, 0.02]
/** Clock turns per loop for systems with lanes (see useOrbitClock's `turns`). */
export const LANE_TURNS = 8

/** Moon `i`'s lane in `frame`: its frame (radii and tilt) and speed. */
export function moonLane(frame: OrbitFrame, i: number): { frame: OrbitFrame; speed: number } {
  const j = i % MOON_SPEEDS.length
  const k = MOON_DISTANCE[j]!
  return {
    frame: { ...frame, rx: frame.rx * k, ry: frame.ry * k, tilt: frame.tilt + MOON_TILT[j]! },
    speed: MOON_SPEEDS[j]!,
  }
}

/**
 * One body circling the centre at `phase` along the shared clock `t` (at `speed` times it): position on the
 * tilted ellipse, depth scale and fade (smaller and dimmer behind), zIndex by depth (the planet sits at 50), its
 * own Y-axis turn, and a shine as it passes the front. `onPress` makes it tappable.
 */
export function OrbitMoon({
  coin,
  phase,
  t,
  frame,
  speed = 1,
  shine = true,
  depthSort = true,
  label,
  onPress,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  speed?: number
  shine?: boolean
  /** Re-stack front and back moons (needed around a planet; off for the dimmed background ring). */
  depthSort?: boolean
  label?: string
  onPress?: () => void
}) {
  const { cx, cy, rx, ry, tilt, size } = frame
  const d = faceDiameter(size)
  const style = useAnimatedStyle(() => {
    const a = t.value * speed + phase
    const p = orbitPose(a)
    const pt = orbitPoint(a, rx, ry, tilt)
    const transform = [{ translateX: pt.x }, { translateY: pt.y }, { scale: p.scale }, { scaleX: p.turn }]
    return depthSort ? { zIndex: orbitZ(a), opacity: p.opacity, transform } : { opacity: p.opacity, transform }
  })
  const art = (
    <CoinArt
      symbol={coin.symbol}
      image={coin.image ?? knownLogo(coin.symbol)}
      size={size}
      faceChildren={shine ? <MoonShine d={d} t={t} phase={phase} speed={speed} /> : null}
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

/** The shine band crossing a moon's face as it passes the front; its own component so moons without it skip it. */
function MoonShine({ d, t, phase, speed }: { d: number; t: SharedValue<number>; phase: number; speed: number }) {
  const style = useAnimatedStyle(() => {
    const a = t.value * speed + phase
    const front = Math.min(1, Math.max(0, (orbitDepth(a) - 0.82) / 0.18))
    return { opacity: front, transform: [{ translateX: -Math.cos(a) * d * 1.6 }, { rotate: '20deg' }] }
  })
  return <ShineBand d={d} style={style} />
}

/** The planet in the middle of a frame, between the back and front moons; its surface turns with `t`. */
export function PlanetAt({
  frame,
  id,
  name,
  heat,
  temperature,
  morphFrom,
  t,
}: {
  frame: OrbitFrame
  id: string
  name: string
  heat?: HeatLabel
  temperature?: number | null
  morphFrom?: number | null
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
        t={t}
        spin={2 / LANE_TURNS}
      />
    </View>
  )
}

/** A spacing of `n` phases around the orbit. */
export const phases = (n: number) => Array.from({ length: n }, (_, i) => (i / Math.max(1, n)) * Math.PI * 2)

/**
 * A theme's planet with its coins circling as moons, each in its own lane (speed, distance, tilt), passing behind
 * and in front of the planet. One shared clock per system, on the UI thread: `turnMs` is one orbit at base speed
 * (hotter is faster: a cold planet's coins 1.6x slower, a giant's fastest). It stops when `paused`, off-screen, in the background, while a list
 * scrolls, and with reduce motion. `onMoonPress` makes each moon tappable (the theme screen).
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
  onMoonPress?: (i: number) => void
  /** Screen-reader label of moon `i` when moons are tappable. */
  moonLabel?: (i: number) => string
  style?: StyleProp<ViewStyle>
}) {
  const [width, setWidth] = useState(0)
  const t = useOrbitClock({ turnMs: heatTurnMs(turnMs, heat, temperature), paused, turns: LANE_TURNS })
  const shown = moons.slice(0, max)
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const frame = width > 0 ? frameFor(width, height, shown.length) : null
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
      {frame ? (
        <>
          <PlanetAt
            frame={frame}
            id={id}
            name={name}
            heat={heat}
            temperature={temperature}
            morphFrom={morphFrom}
            t={t}
          />
          {shown.map((m, i) => {
            const lane = moonLane(frame, i)
            return (
              <OrbitMoon
                key={`${m.symbol}${i}`}
                coin={m}
                phase={ph[i]!}
                t={t}
                frame={lane.frame}
                speed={lane.speed}
                shine={shine}
                label={moonLabel ? moonLabel(i) : `${m.symbol} moon`}
                onPress={onMoonPress ? () => onMoonPress(i) : undefined}
              />
            )
          })}
        </>
      ) : null}
    </View>
  )
}
