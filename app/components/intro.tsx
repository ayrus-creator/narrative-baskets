import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { fonts, palette } from '@/components/theme'
import { api } from '@/lib/api'
import { INTRO_HANDOFF_MS, canSkipIntro, introAppFade, introEndMs, introRingPose } from '@/lib/intro'
import { useMotion } from '@/lib/motion'

/**
 * The cold-start intro, over the space background: the background's own coin ring, centred and full strength,
 * with "Orbit" fading in. Themes load meanwhile (the same query Home uses); it ends when they're ready after
 * 3 s, or at 5 s. Then the same ring shrinks and moves to its background spot while Home fades in. A tap skips
 * it after 1 s. Reduce motion: the ring stays in its spot and it's a plain fade.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const motion = useMotion()
  const [start] = useState(() => Date.now())
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), retry: false })
  // When the themes arrived (or failed), from launch.
  const readyAt = q.isSuccess ? q.dataUpdatedAt - start : q.isError ? q.errorUpdatedAt - start : null
  const [leaving, setLeaving] = useState(false)
  const title = useSharedValue(0)
  const overlay = useSharedValue(1)

  useEffect(() => {
    if (!motion) introRingPose.set(1)
    title.set(withDelay(300, withTiming(1, { duration: motion ? 1_200 : 400 })))
  }, [motion, title])

  const leave = useCallback(() => {
    if (leaving) return
    setLeaving(true)
    const ease = { duration: INTRO_HANDOFF_MS, easing: Easing.inOut(Easing.cubic) }
    if (motion) introRingPose.set(withTiming(1, ease))
    introAppFade.set(withTiming(1, ease))
    overlay.set(
      withTiming(0, { duration: INTRO_HANDOFF_MS * 0.6 }, (done) => {
        if (done) runOnJS(onDone)()
      }),
    )
  }, [leaving, motion, onDone, overlay])

  useEffect(() => {
    const id = setTimeout(leave, Math.max(0, introEndMs(readyAt) - (Date.now() - start)))
    return () => clearTimeout(id)
  }, [leave, readyAt, start])

  const titleStyle = useAnimatedStyle(() => ({
    opacity: title.value,
    transform: [{ scale: 0.94 + 0.06 * title.value }],
  }))
  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlay.value }))

  return (
    <Animated.View style={[StyleSheet.absoluteFill, overlayStyle]} testID="intro">
      <Pressable
        style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
        onPress={() => {
          if (canSkipIntro(Date.now() - start)) leave()
        }}
        accessibilityRole="button"
        accessibilityLabel="Orbit. Tap to continue"
      >
        <Animated.View style={[{ alignItems: 'center', gap: 6 }, titleStyle]}>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 44,
              color: palette.text,
              letterSpacing: 1,
              textShadowColor: 'rgba(255,90,120,0.55)',
              textShadowRadius: 18,
            }}
          >
            Orbit
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  )
}
