import { PropsWithChildren, useEffect, useRef, useState } from 'react'
import { StyleProp, Text, TextStyle, View, ViewStyle } from 'react-native'
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useMotion } from '@/lib/motion'

/** Cards entering one after another, 40 ms apart, on a spring. Plain view with reduce motion. */
export function Stagger({
  index,
  children,
  style,
}: PropsWithChildren<{ index: number; style?: StyleProp<ViewStyle> }>) {
  const motion = useMotion()
  return (
    <Animated.View
      style={style}
      entering={
        motion
          ? FadeInDown.delay(Math.min(index, 12) * 40)
              .springify()
              .damping(18)
              .stiffness(180)
          : undefined
      }
    >
      {children}
    </Animated.View>
  )
}

/** Eases from `from` to `to` over `ms` (ease-out cubic) on the JS thread; `to` at once with reduce motion. */
export function useCountUp(to: number, ms = 900, from = 0): number {
  const motion = useMotion()
  const [v, setV] = useState(from)
  const last = useRef(from)
  useEffect(() => {
    if (!motion || !Number.isFinite(to)) return
    const start = last.current
    const t0 = Date.now()
    let raf = 0
    const step = () => {
      const p = Math.min(1, (Date.now() - t0) / ms)
      const cur = start + (to - start) * (1 - (1 - p) ** 3)
      last.current = cur
      setV(cur)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, ms, motion])
  return motion && Number.isFinite(to) ? v : to
}

/** A number that counts up to `value`, formatted by `format`. Screen readers get the final value. */
export function CountUp({
  value,
  format,
  style,
  ms,
}: {
  value: number
  format: (n: number) => string
  style?: StyleProp<TextStyle>
  ms?: number
}) {
  const v = useCountUp(value, ms)
  return (
    <Text style={style} accessibilityLabel={format(value)} adjustsFontSizeToFit numberOfLines={1}>
      {format(v)}
    </Text>
  )
}

/** Reveals its child left to right (charts drawing in). `revealKey` replays it, e.g. on a new time range. */
export function DrawIn({
  width,
  height,
  revealKey,
  children,
}: PropsWithChildren<{ width: number; height: number; revealKey?: string }>) {
  const motion = useMotion()
  const w = useSharedValue(motion ? 0 : width)
  useEffect(() => {
    if (!motion) {
      w.set(width)
      return
    }
    w.set(0)
    w.set(withTiming(width, { duration: 900, easing: Easing.out(Easing.cubic) }))
  }, [w, width, motion, revealKey])
  const style = useAnimatedStyle(() => ({ width: w.value }))
  return (
    <Animated.View style={[{ height, overflow: 'hidden' }, style]}>
      <View style={{ width, height }}>{children}</View>
    </Animated.View>
  )
}
