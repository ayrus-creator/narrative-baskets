import { Canvas, Picture, Skia } from '@shopify/react-native-skia'
import { useMemo, useState } from 'react'
import { LayoutChangeEvent, Pressable, StyleProp, StyleSheet, View, ViewStyle, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated'
import { CoinArt, coinSizeOf, thickOf } from '@/components/chrome-coin'
import { Planet, PlanetSymbol, bodyKind, heatTurnMs } from '@/components/planet'
import type { HeatLabel } from '@/lib/api'
import { knownLogo } from '@/lib/known-coins'
import { bodyScale, temperatureOf, useTemperature } from '@/lib/heat-body'
import { useMotion } from '@/lib/motion'
import { ORBIT_REST, orbitDepth, orbitPoint, orbitPose, orbitZ, useOrbitClock } from '@/lib/orbit'
import { useCoinArts } from '@/lib/skia/coin-art'
import { CanvasBoundary } from '@/components/canvas-boundary'
import { drawBody, drawCoin, makePaints } from '@/lib/skia/draw'
import { isLowEnd } from '@/lib/device'

export interface MoonCoin {
  symbol: string
  image?: string | null
  /** Sizes the coin against the others in its system (log scale). */
  marketCapUsd?: number | null
}

const LITE = isLowEnd()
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
export const ORBIT_SPEEDUP = 2.7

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

interface OrbitSystemProps {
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
  /** Coin size multiplier (list cards draw their coins bigger so the metal and logos show). */
  coinScale?: number
  turnMs?: number
  /** Kept for callers (every coin has its specular sweep now). */
  shine?: boolean
  label?: string
  paused?: boolean
  /** Kept for callers. */
  detail?: boolean
  estimatedWidth?: number
  onMoonPress?: (i: number) => void
  /** Screen-reader label of moon `i` when moons are tappable. */
  moonLabel?: (i: number) => string
  style?: StyleProp<ViewStyle>
}

/** A width to draw the first frame with before layout reports the real one (so a card is never blank). */
const useFirstWidth = (estimate?: number) => {
  const win = useWindowDimensions().width
  return estimate ?? Math.max(200, win - 56)
}

/**
 * A theme's body with its coins as moons, drawn in ONE Skia canvas: each frame is a single picture recorded on the
 * UI thread from the shared clock (moons behind, the body, moons in front), so there is no per-frame JS and no
 * view re-stacking. Moons ride one tidy ring, evenly spaced, each turning on its own axis, sized by market cap,
 * darker behind and brighter in front (never see-through). The body follows the heat scale. It holds still when
 * `paused`, in the background, while a list scrolls, and with reduce motion; a still frame is always drawn.
 * `onMoonPress`: tap a moon (also reachable by screen readers through invisible buttons).
 */
export function OrbitSystem(props: OrbitSystemProps) {
  return (
    <CanvasBoundary
      name="orbit"
      fallback={<View testID="orbit-fallback" style={[{ height: props.height ?? 120 }, props.style]} />}
    >
      <OrbitCanvas {...props} />
    </CanvasBoundary>
  )
}

function OrbitCanvas({
  id,
  name,
  moons,
  height = 120,
  max = 6,
  coinScale = 1,
  turnMs = 24_000,
  heat,
  temperature,
  morphFrom,
  label,
  paused = false,
  estimatedWidth,
  onMoonPress,
  moonLabel,
  style,
}: OrbitSystemProps) {
  const motion = useMotion()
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
  const arts = useCoinArts(shown)
  const target = temperatureOf(temperature, heat)
  const temp = useTemperature(target, morphFrom, motion)
  const frame = frameFor(width, height, shown.length)
  const D = planetSize(frame)
  const paints = useMemo(() => makePaints(Math.max(4, D * 0.16), LITE), [D])
  const ph = phases(shown.length)
  const spins = shown.map((_, i) => coinSpin(i))
  const thicks = sizes.map(thickOf)

  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder()
    const c = rec.beginRecording({ x: 0, y: 0, width, height })
    const clock = t.value
    const order: number[] = []
    for (let i = 0; i < ph.length; i++) order.push(i)
    order.sort((x, y) => Math.sin(clock + ph[x]!) - Math.sin(clock + ph[y]!))
    let bodyDrawn = false
    for (const i of order) {
      const a = clock + ph[i]!
      const depth = orbitDepth(a)
      if (!bodyDrawn && depth >= 0.5) {
        drawBody(c, paints, frame.cx, frame.cy, D, temp.value, clock)
        bodyDrawn = true
      }
      const art = arts[i]
      if (!art) continue
      const pt = orbitPoint(a, frame.rx, frame.ry, frame.tilt)
      const p = orbitPose(a)
      const d = frame.size * sizes[i]! * p.scale * 0.9 * coinScale
      const spin = spins[i]!
      drawCoin(
        c,
        art,
        paints,
        frame.cx + pt.x,
        frame.cy + pt.y,
        d,
        thicks[i]!,
        clock * spin.k + spin.phase,
        0.45 + 0.55 * depth,
      )
    }
    if (!bodyDrawn) drawBody(c, paints, frame.cx, frame.cy, D, temp.value, clock)
    return rec.finishRecordingAsPicture()
  })

  const symbolStyle = useAnimatedStyle(() => ({ transform: [{ scale: bodyScale(temp.value) }] }))
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const interactive = !!onMoonPress
  // A tap on the canvas picks the nearest moon (positions at the clock's current value).
  const pick = (x: number, y: number) => {
    if (!onMoonPress) return
    const clock = t.get()
    let best = -1
    let bestD = Infinity
    shown.forEach((_, i) => {
      const a = clock + ph[i]!
      const pt = orbitPoint(a, frame.rx, frame.ry, frame.tilt)
      const dist = Math.hypot(frame.cx + pt.x - x, frame.cy + pt.y - y)
      if (dist < bestD) [best, bestD] = [i, dist]
    })
    if (best >= 0 && bestD < frame.size * 0.9) onMoonPress(best)
  }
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
      <Canvas style={{ width, height }} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
      <Animated.View
        pointerEvents="none"
        style={[
          { position: 'absolute', left: frame.cx - D * 0.8, top: frame.cy - D * 0.8, width: D * 1.6, height: D * 1.6 },
          symbolStyle,
        ]}
        accessibilityLabel={`${name} ${bodyKind(target) === 'star' ? 'star' : 'planet'}`}
        testID="planet"
      >
        <PlanetSymbol id={id} name={name} size={D} cold={bodyKind(target) === 'planet'} />
      </Animated.View>
      {interactive ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={(e) => pick(e.nativeEvent.locationX, e.nativeEvent.locationY)}
          accessible={false}
        />
      ) : null}
      {interactive
        ? shown.map((m, i) => (
            <Pressable
              key={`${m.symbol}${i}`}
              onPress={() => onMoonPress?.(i)}
              accessibilityRole="button"
              accessibilityLabel={moonLabel ? moonLabel(i) : `${m.symbol} moon`}
              style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 }}
            />
          ))
        : null}
    </View>
  )
}

/**
 * A still system drawn with plain views (no Skia): for image captures (the share card), which can't read a GPU
 * canvas. The body and the coins rest at a fixed pose.
 */
export function StillSystem({
  id,
  name,
  moons,
  height = 130,
  max = 6,
  heat,
  temperature,
}: {
  id: string
  name: string
  moons: MoonCoin[]
  height?: number
  max?: number
  heat?: HeatLabel
  temperature?: number | null
}) {
  const first = useFirstWidth()
  const [measured, setWidth] = useState(0)
  const width = measured || first
  const still = useSharedValue(ORBIT_REST)
  const shown = moons.slice(0, max)
  const frame = frameFor(width, height, shown.length)
  const ph = phases(shown.length)
  return (
    <View
      style={{ height }}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessibilityLabel={`${name}: ${shown.length} moons, ${shown.map((m) => m.symbol).join(', ')}`}
    >
      <PlanetAt frame={frame} id={id} name={name} heat={heat} temperature={temperature} t={still} detail={false} />
      {shown.map((m, i) => {
        const a = ORBIT_REST + ph[i]!
        const pt = orbitPoint(a, frame.rx, frame.ry, frame.tilt)
        const p = orbitPose(a)
        const size = frame.size * p.scale
        return (
          <View
            key={`${m.symbol}${i}`}
            style={{
              position: 'absolute',
              left: frame.cx + pt.x - size / 2,
              top: frame.cy + pt.y - size / 2,
              zIndex: orbitZ(a),
            }}
          >
            <CoinArt symbol={m.symbol} image={m.image ?? knownLogo(m.symbol)} size={size} shine={false} />
          </View>
        )
      })}
    </View>
  )
}
