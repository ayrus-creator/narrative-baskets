import { Image as CachedImage } from 'expo-image'
import { useEffect, useState } from 'react'
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native'
import { OrbitMoon } from '@/components/orbit'
import { Glow } from '@/components/ui'
import { RING_COINS, type RingCoin } from '@/lib/known-coins'
import { useOrbitClock } from '@/lib/orbit'

export { RING_COINS, type RingCoin }

/** One turn of the wheel. */
export const RING_TURN_MS = 30_000

/** The pose maths, shared with every planet's moons (lib/orbit). */
export { orbitPose as ringPose } from '@/lib/orbit'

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
  const [width, setWidth] = useState(0)
  const t = useOrbitClock({ turnMs: RING_TURN_MS, paused, yieldToShows: true })

  useEffect(() => {
    void CachedImage.prefetch(
      coins.map((c) => c.image),
      'memory-disk',
    ).catch(() => undefined)
  }, [coins])

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const n = coins.length
  // Same motion as a planet's moons: the ring is the empty system the orbits come from.
  const frame = {
    cx: width / 2,
    cy: height / 2,
    rx: width * 0.36,
    ry: height * 0.16,
    tilt: (-8 * Math.PI) / 180,
    size: Math.min(width * 0.24, height * 0.38, 112),
  }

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
        <View style={{ flex: 1, opacity: 1 - dim }}>
          {coins.map((c, i) => (
            <OrbitMoon key={`${c.symbol}${i}`} coin={c} phase={(i / n) * Math.PI * 2} t={t} frame={frame} />
          ))}
        </View>
      ) : null}
    </View>
  )
}
