import { Image as CachedImage } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native'
import { OrbitMoon } from '@/components/orbit'
import { Glow } from '@/components/ui'
import { RING_COINS, type RingCoin } from '@/lib/known-coins'
import { useOrbitClock } from '@/lib/orbit'

export { RING_COINS, type RingCoin }

/** One turn of the wheel. */
export const RING_TURN_MS = 30_000
/** Never more coins than this (each coin is two animated views); low-end phones get RING_COINS_LITE. */
export const RING_MAX = 10
export const RING_COINS_LITE = 7

/** The pose maths, shared with every planet's moons (lib/orbit). */
export { orbitPose as ringPose } from '@/lib/orbit'

/**
 * A ring of chrome coins with real token logos, turning like a 3D wheel on a tilted ellipse (~30 s a turn) over
 * black with a crimson glow. Decorative. Transforms and opacity only, on the UI thread; logos are prefetched and
 * cached. It stops while its screen is not focused, the app is in the background, a big animation holds the rings
 * (useHoldRings), a list scrolls, `paused` is set, or reduce motion is on (then it rests, still). `bare` drops the
 * black backing and glow, for the space background where the ring floats over the starfield. `lite` (low-end
 * phones): 7 coins, no shine band and no depth re-stacking, so each coin is one animated view.
 */
export function CoinRing3D({
  coins = RING_COINS,
  height = 300,
  dim = 0,
  paused = false,
  bare = false,
  lite = false,
  turnMs = RING_TURN_MS,
  style,
}: {
  coins?: RingCoin[]
  height?: number
  /** 0 = full strength; 0.4 = dimmed by 40% (behind text). */
  dim?: number
  paused?: boolean
  bare?: boolean
  lite?: boolean
  turnMs?: number
  style?: StyleProp<ViewStyle>
}) {
  const [width, setWidth] = useState(0)
  const t = useOrbitClock({ turnMs, paused, yieldToShows: true })

  const shown = useMemo(() => coins.slice(0, lite ? RING_COINS_LITE : RING_MAX), [coins, lite])
  useEffect(() => {
    void CachedImage.prefetch(
      shown.map((c) => c.image),
      'memory-disk',
    ).catch(() => undefined)
  }, [shown])

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))
  const n = shown.length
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
      style={[{ height, overflow: 'hidden' }, bare ? null : { backgroundColor: '#000' }, style]}
    >
      {bare ? null : <Glow opacity={0.9} style={{ left: '10%', right: '10%', top: '12%', bottom: '12%' }} />}
      {width > 0 ? (
        <View style={{ flex: 1, opacity: 1 - dim }}>
          {shown.map((c, i) => (
            <OrbitMoon
              key={`${c.symbol}${i}`}
              coin={c}
              phase={(i / n) * Math.PI * 2}
              t={t}
              frame={frame}
              shine={!lite}
              depthSort={!lite}
            />
          ))}
        </View>
      ) : null}
    </View>
  )
}
