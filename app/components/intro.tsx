import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { Easing, runOnJS, withDelay, withTiming, type SharedValue } from 'react-native-reanimated'
import type { IntroValues } from '@/components/space-background'
import {
  INTRO_GROW_AT,
  INTRO_GROW_MS,
  IntroTimeline,
  SHORT_INTRO,
  canSkipIntro,
  flipAt,
  gatherAt,
  introEndMs,
} from '@/lib/intro'
import { useMotion } from '@/lib/motion'
import { useThemes } from '@/lib/theme-cache'

/**
 * The cold-start intro's timeline (the background canvas draws it, on the UI thread): "ORBIT" as the splash showed
 * it (same size, place and colour), growing once the splash has faded and then holding still; each letter turning
 * into a ring coin, one after another; the coins pulling apart onto the ring, which turns; then the ring settling
 * into its spot as Home fades in. `timeline`: the full ~11 s version on the first launch, ~3 s after that (themes
 * load meanwhile; if they're late the ring keeps turning up to 2 s more). A tap skips it after 1 s. Reduce motion:
 * the word, then a plain fade.
 */
export function Intro({
  values,
  appFade,
  onDone,
  timeline = SHORT_INTRO,
}: {
  values: IntroValues
  appFade: SharedValue<number>
  onDone: () => void
  timeline?: IntroTimeline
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
    // Linear here: each letter eases its own turn (lib/intro letterFlip), one after another.
    values.flip.set(withDelay(flipAt(timeline), withTiming(1, { duration: timeline.flipMs, easing: Easing.linear })))
    const gatherEase = { duration: timeline.gatherMs, easing: Easing.inOut(Easing.cubic) }
    values.gather.set(withDelay(gatherAt(timeline), withTiming(1, gatherEase)))
    // The rest of the ring fades in as the letter-coins reach it.
    values.show.set(
      withDelay(gatherAt(timeline) + timeline.gatherMs * 0.5, withTiming(1, { duration: timeline.gatherMs * 0.6 })),
    )
  }, [motion, values, timeline])

  const leave = useCallback(() => {
    if (leaving) return
    setLeaving(true)
    const handoff = { duration: timeline.handoffMs, easing: Easing.inOut(Easing.cubic) }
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
  }, [leaving, motion, values, appFade, onDone, timeline])

  useEffect(() => {
    const id = setTimeout(leave, Math.max(0, introEndMs(readyAt, timeline) - (Date.now() - start)))
    return () => clearTimeout(id)
  }, [leave, readyAt, start, timeline])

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
