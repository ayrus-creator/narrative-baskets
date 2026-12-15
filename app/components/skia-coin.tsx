import { Canvas, Picture, Skia } from '@shopify/react-native-skia'
import { memo, useEffect, useMemo } from 'react'
import { View } from 'react-native'
import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { CanvasBoundary } from '@/components/canvas-boundary'
import { useMotion } from '@/lib/motion'
import { useAppActive } from '@/lib/ring-pause'
import { useCoinArts } from '@/lib/skia/coin-art'
import { drawCoin, makePaints } from '@/lib/skia/draw'

/**
 * One big metal coin turning slowly on its own axis (the coin screen), drawn by Skia on the UI thread: cached face
 * and reeded edge, visible thickness, a specular sweep. Rests at an angle with reduce motion.
 */
export const SpinningCoin = memo(function SpinningCoin(props: CoinProps) {
  const { symbol, size } = props
  return (
    <CanvasBoundary
      name="coin"
      fallback={
        <View
          testID="coin-fallback"
          accessibilityLabel={`${symbol} coin`}
          style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
        >
          <View
            style={{ width: size * 0.86, height: size * 0.86, borderRadius: size * 0.43, backgroundColor: '#B9BDC5' }}
          />
        </View>
      }
    >
      <CoinCanvas {...props} />
    </CanvasBoundary>
  )
})

interface CoinProps {
  symbol: string
  image?: string | null
  size: number
}

function CoinCanvas({ symbol, image, size }: CoinProps) {
  const motion = useMotion()
  const active = useAppActive()
  const coins = useMemo(() => [{ symbol, image }], [symbol, image])
  const [art] = useCoinArts(coins)
  const paints = useMemo(() => makePaints(6), [])
  const t = useSharedValue(0.42)
  useEffect(() => {
    if (!motion || !active) return
    const from = t.get()
    t.set(withRepeat(withTiming(from + Math.PI * 2, { duration: 7000, easing: Easing.linear }), -1))
    return () => cancelAnimation(t)
  }, [motion, active, t])
  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder()
    const c = rec.beginRecording({ x: 0, y: 0, width: size, height: size })
    if (art) drawCoin(c, art, paints, size / 2, size / 2, size * 0.86, 0.14, t.value, 1)
    return rec.finishRecordingAsPicture()
  })
  return (
    <View accessibilityLabel={`${symbol} coin`} style={{ width: size, height: size }}>
      <Canvas style={{ width: size, height: size }}>
        <Picture picture={picture} />
      </Canvas>
    </View>
  )
}
