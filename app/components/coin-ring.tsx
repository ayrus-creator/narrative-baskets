import { Image as CachedImage } from 'expo-image'
import { useEffect, useState } from 'react'
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { CoinArt, ShineBand, faceDiameter } from '@/components/chrome-coin'
import { Glow } from '@/components/ui'
import { useMotion } from '@/lib/motion'
import { RING_COINS, type RingCoin } from '@/lib/known-coins'
import { useAppActive, useRingsHeld, useScreenFocused } from '@/lib/ring-pause'

export { RING_COINS, type RingCoin }

/** One turn of the wheel. */
export const RING_TURN_MS = 30_000
/** Where the wheel rests when paused from the start (reduce motion): SOL at the front. */
const REST = Math.PI / 2

/** Depth of a coin at angle `a`: 1 at the front of the ellipse, 0 at the back. */
export function ringDepth(a: number): number {
  'worklet'
  return (Math.sin(a) + 1) / 2
}

/** Scale, opacity and the coin's own Y-axis turn at angle `a` (pure, for the worklet and tests). */
export function ringPose(a: number) {
  'worklet'
  const d = ringDepth(a)
  return {
    depth: d,
    scale: 0.55 + 0.45 * d,
    opacity: 0.28 + 0.72 * d * d,
    // Face-on at the front and the back, edge-on at the sides.
    turn: Math.max(0.07, Math.abs(Math.sin(a))),
  }
}

function RingSlot({
  coin,
  phase,
  t,
  size,
  rx,
  ry,
  cx,
  cy,
}: {
  coin: RingCoin
  phase: number
  t: SharedValue<number>
  size: number
  rx: number
  ry: number
  cx: number
  cy: number
}) {
  const d = faceDiameter(size)
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const p = ringPose(a)
    return {
      zIndex: Math.round(p.depth * 100),
      opacity: p.opacity,
      transform: [
        { translateX: Math.cos(a) * rx },
        { translateY: Math.sin(a) * ry },
        { scale: p.scale },
        { scaleX: p.turn },
      ],
    }
  })
  // The shine crosses the face while the coin passes the front.
  const shine = useAnimatedStyle(() => {
    const a = t.value + phase
    const front = Math.min(1, Math.max(0, (ringDepth(a) - 0.82) / 0.18))
    return { opacity: front, transform: [{ translateX: -Math.cos(a) * d * 1.6 }, { rotate: '20deg' }] }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}>
      <CoinArt symbol={coin.symbol} image={coin.image} size={size} faceChildren={<ShineBand d={d} style={shine} />} />
    </Animated.View>
  )
}

/**
 * A ring of chrome coins with real token logos, turning like a 3D wheel on a tilted ellipse (~30 s a turn) over
 * black with a crimson glow. Decorative. Transforms and opacity only, on the UI thread; logos are prefetched and
 * cached. It stops while its screen is not focused, the app is in the background, a big animation holds the rings
 * (useHoldRings), `paused` is set, or reduce motion is on (then it rests, still).
 */
export function CoinRing3D({
  coins = RING_COINS,
  height = 300,
  dim = 0,
  paused = false,
  style,
}: {
  coins?: RingCoin[]
  height?: number
  /** 0 = full strength; 0.4 = dimmed by 40% (behind text). */
  dim?: number
  paused?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const motion = useMotion()
  const focused = useScreenFocused()
  const active = useAppActive()
  const held = useRingsHeld()
  const running = motion && focused && active && !paused && !held
  const [width, setWidth] = useState(0)
  const t = useSharedValue(REST)

  useEffect(() => {
    void CachedImage.prefetch(
      coins.map((c) => c.image),
      'memory-disk',
    ).catch(() => undefined)
  }, [coins])

  useEffect(() => {
    if (!running) return
    // From wherever it stopped: one full turn, repeated (a turn ends where it began, so the loop is seamless).
    const from = t.get()
    t.set(withRepeat(withTiming(from + Math.PI * 2, { duration: RING_TURN_MS, easing: Easing.linear }), -1))
    return () => cancelAnimation(t)
  }, [running, t])

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const size = Math.min(width * 0.24, height * 0.38, 112)
  const rx = width * 0.36
  const ry = height * 0.16
  const n = coins.length

  return (
    <View
      testID="coin-ring"
      onLayout={onLayout}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ height, backgroundColor: '#000', overflow: 'hidden' }, style]}
    >
      <Glow opacity={0.9} style={{ left: '10%', right: '10%', top: '12%', bottom: '12%' }} />
      {width > 0 ? (
        <View style={{ flex: 1, opacity: 1 - dim, transform: [{ rotate: '-8deg' }] }}>
          {coins.map((c, i) => (
            <RingSlot
              key={`${c.symbol}${i}`}
              coin={c}
              phase={(i / n) * Math.PI * 2}
              t={t}
              size={size}
              rx={rx}
              ry={ry}
              cx={width / 2}
              cy={height / 2}
            />
          ))}
        </View>
      ) : null}
    </View>
  )
}
