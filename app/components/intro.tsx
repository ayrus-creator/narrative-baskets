import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { Easing, runOnJS, withDelay, withTiming, type SharedValue } from 'react-native-reanimated'
import type { IntroValues } from '@/components/space-background'
import {
  INTRO_FLIP_AT,
  INTRO_FLIP_MS,
  INTRO_GATHER_AT,
  INTRO_GATHER_MS,
  INTRO_GROW_AT,
  INTRO_GROW_MS,
  INTRO_HANDOFF_MS,
  canSkipIntro,
  introEndMs,
} from '@/lib/intro'
import { useMotion } from '@/lib/motion'
import { useThemes } from '@/lib/theme-cache'

/**
 * The cold-start intro's timeline (the background canvas draws it, on the UI thread): "ORBIT" as the splash showed
 * it (same size, place and colour), growing once the splash has faded, then each letter
 * flipping into a ring coin, the coins pulling apart onto the ring, the ring settling into its spot as Home fades
 * in. Themes load meanwhile; it ends when they're ready after 3 s, or at 5 s. A tap skips it after 1 s. Reduce
 * motion: the word, then a plain fade.
 */
export function Intro({
  values,
  appFade,
  onDone,
}: {
  values: IntroValues
  appFade: SharedValue<number>
  onDone: () => void
}) {
  const motion = useMotion()
  const [start] = useState(() => Date.now())
  const q = useThemes()
  const readyAt = q.isSuccess ? Math.max(0, q.dataUpdatedAt - start) : q.isError ? q.errorUpdatedAt - start : null
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    // The word is already up (it is the splash's word, at the splash's size): no fade-in, no jump.
    values.active.set(1)
    values.letters.set(1)
    if (!motion) {
      // Reduce motion: the word stays as the splash showed it.
      values.pose.set(1)
      values.show.set(1)
      return
    }
    // Once the splash has faded away, the word grows to its intro size, then the letters flip.
    values.grow.set(
      withDelay(INTRO_GROW_AT, withTiming(1, { duration: INTRO_GROW_MS, easing: Easing.out(Easing.cubic) })),
    )
    values.flip.set(withDelay(INTRO_FLIP_AT, withTiming(1, { duration: INTRO_FLIP_MS, easing: Easing.linear })))
    values.gather.set(
      withDelay(INTRO_GATHER_AT, withTiming(1, { duration: INTRO_GATHER_MS, easing: Easing.inOut(Easing.cubic) })),
    )
  }, [motion, values])

  const leave = useCallback(() => {
    if (leaving) return
    setLeaving(true)
    const handoff = { duration: INTRO_HANDOFF_MS, easing: Easing.inOut(Easing.cubic) }
    const finish = () => {
      'worklet'
      values.active.set(0)
      runOnJS(onDone)()
    }
    if (!motion) {
      values.letters.set(withTiming(0, { duration: 300 }))
      appFade.set(withTiming(1, handoff, (done) => done && finish()))
      return
    }
    // Skipped early: finish the growing, the flip and the gathering quickly first.
    values.grow.set(withTiming(1, { duration: 150 }))
    values.flip.set(withTiming(1, { duration: 200 }))
    values.gather.set(withTiming(1, { duration: 300 }))
    values.show.set(withDelay(250, withTiming(1, { duration: 300 })))
    values.pose.set(withDelay(450, withTiming(1, handoff)))
    appFade.set(
      withDelay(
        450,
        withTiming(1, handoff, (done) => done && finish()),
      ),
    )
  }, [leaving, motion, values, appFade, onDone])

  useEffect(() => {
    const id = setTimeout(leave, Math.max(0, introEndMs(readyAt) - (Date.now() - start)))
    return () => clearTimeout(id)
  }, [leave, readyAt, start])

  return (
    <Pressable
      testID="intro"
      style={StyleSheet.absoluteFill}
      onPress={() => {
        if (canSkipIntro(Date.now() - start)) leave()
      }}
      accessibilityRole="button"
      accessibilityLabel="Orbit. Tap to continue"
    />
  )
}
