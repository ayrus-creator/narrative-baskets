import { useState } from 'react'
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native'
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
 * One body circling the centre at `phase` along the shared clock `t`: position on the tilted ellipse, depth scale
 * and fade, zIndex by depth (the planet sits at 50), its own Y-axis turn, and a shine as it passes the front.
 */
export function OrbitMoon({
  coin,
  phase,
  t,
  frame,
  shine = true,
  depthSort = true,
  label,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  shine?: boolean
  /** Re-stack front and back moons (needed around a planet; off for the dimmed background ring). */
  depthSort?: boolean
  label?: string
}) {
  const { cx, cy, rx, ry, tilt, size } = frame
  const d = faceDiameter(size)
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const p = orbitPose(a)
    const pt = orbitPoint(a, rx, ry, tilt)
    const transform = [{ translateX: pt.x }, { translateY: pt.y }, { scale: p.scale }, { scaleX: p.turn }]
    return depthSort ? { zIndex: orbitZ(a), opacity: p.opacity, transform } : { opacity: p.opacity, transform }
  })
  return (
    <Animated.View
      style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}
      accessibilityLabel={label}
    >
      <CoinArt
        symbol={coin.symbol}
        image={coin.image ?? knownLogo(coin.symbol)}
        size={size}
        faceChildren={shine ? <MoonShine d={d} t={t} phase={phase} /> : null}
      />
    </Animated.View>
  )
}

/** The shine band crossing a moon's face as it passes the front; its own component so moons without it skip it. */
function MoonShine({ d, t, phase }: { d: number; t: SharedValue<number>; phase: number }) {
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const front = Math.min(1, Math.max(0, (orbitDepth(a) - 0.82) / 0.18))
    return { opacity: front, transform: [{ translateX: -Math.cos(a) * d * 1.6 }, { rotate: '20deg' }] }
  })
  return <ShineBand d={d} style={style} />
}

/** The planet in the middle of a frame, between the back and front moons. */
export function PlanetAt({ frame, id, name, heat }: { frame: OrbitFrame; id: string; name: string; heat?: HeatLabel }) {
  const s = planetSize(frame)
  return (
    <View style={{ position: 'absolute', left: frame.cx - s / 2, top: frame.cy - s / 2, zIndex: 50 }}>
      <Planet id={id} name={name} size={s} heat={heat} />
    </View>
  )
}

/** A spacing of `n` phases around the orbit. */
export const phases = (n: number) => Array.from({ length: n }, (_, i) => (i / Math.max(1, n)) * Math.PI * 2)

/**
 * A theme's planet with its safe coins circling as moons. `turnMs`: one orbit (slow on cards). Uses the same clock
 * as the coin ring, so it stops off-screen, in the background and with reduce motion. `heat` picks the body (star,
 * ringed planet, cooling planet); Fading systems also turn slower.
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
  label,
  style,
}: {
  id: string
  name: string
  heat?: HeatLabel
  moons: MoonCoin[]
  height?: number
  max?: number
  turnMs?: number
  shine?: boolean
  label?: string
  style?: StyleProp<ViewStyle>
}) {
  const [width, setWidth] = useState(0)
  const t = useOrbitClock({ turnMs: heatTurnMs(turnMs, heat) })
  const shown = moons.slice(0, max)
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const frame = width > 0 ? frameFor(width, height, shown.length) : null
  const ph = phases(shown.length)
  return (
    <View
      onLayout={onLayout}
      style={[{ height }, style]}
      accessible
      accessibilityLabel={label ?? `${name}: ${shown.length} moons, ${shown.map((m) => m.symbol).join(', ')}`}
    >
      {frame ? (
        <>
          <PlanetAt frame={frame} id={id} name={name} heat={heat} />
          {shown.map((m, i) => (
            <OrbitMoon key={`${m.symbol}${i}`} coin={m} phase={ph[i]!} t={t} frame={frame} shine={shine} />
          ))}
        </>
      ) : null}
    </View>
  )
}
