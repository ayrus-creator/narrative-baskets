import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { CoinArt, coinSizeOf, thickOf } from '@/components/chrome-coin'
import { RING_COINS_LITE, RING_MAX, ringFrame } from '@/components/coin-ring'
import { coinSpin } from '@/components/orbit'
import { INTRO_RING_SCALE, type IntroValues, ringLayout } from '@/components/space-background'
import { fonts, palette } from '@/components/theme'
import { api } from '@/lib/api'
import { isLowEnd } from '@/lib/device'
import {
  INTRO_FLIP_AT,
  INTRO_FLIP_MS,
  INTRO_GATHER_AT,
  INTRO_GATHER_MS,
  INTRO_HANDOFF_MS,
  INTRO_LETTERS_MS,
  INTRO_WORD,
  canSkipIntro,
  introEndMs,
  letterRingIndex,
} from '@/lib/intro'
import { RING_COINS } from '@/lib/known-coins'
import { useMotion } from '@/lib/motion'
import { orbitPoint, orbitPose } from '@/lib/orbit'

const clamp01 = (x: number) => {
  'worklet'
  return Math.min(1, Math.max(0, x))
}
const ease = (x: number) => {
  'worklet'
  return x * x * (3 - 2 * x)
}

/**
 * The cold-start intro, over the space background: "ORBIT" in the display font; each letter flips like a coin and
 * comes round as a tinted chrome coin; the coins pull apart onto the background ring's orbit (same clock, same
 * coins, same spot), the ring appears around them, and it shrinks into its background spot while Home fades in.
 * Themes load meanwhile; it ends when they're ready after 3 s, or at 5 s. A tap skips it after 1 s. Reduce
 * motion: the word, then a plain fade (the ring already in its spot).
 */
export function Intro({
  values,
  appFade,
  clock,
  onDone,
}: {
  values: IntroValues
  appFade: SharedValue<number>
  clock: SharedValue<number>
  onDone: () => void
}) {
  const motion = useMotion()
  const { width, height } = useWindowDimensions()
  const [start] = useState(() => Date.now())
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), retry: false })
  // When the themes arrived (or failed), from launch; a saved list counts as ready at once.
  const readyAt = q.isSuccess ? Math.max(0, q.dataUpdatedAt - start) : q.isError ? q.errorUpdatedAt - start : null
  const [leaving, setLeaving] = useState(false)
  const letters = useSharedValue(0)
  const flip = useSharedValue(0)
  const gather = useSharedValue(0)
  const overlay = useSharedValue(1)

  useEffect(() => {
    letters.set(withTiming(1, { duration: INTRO_LETTERS_MS }))
    if (!motion) {
      values.pose.set(1)
      values.show.set(1)
      return
    }
    flip.set(withDelay(INTRO_FLIP_AT, withTiming(1, { duration: INTRO_FLIP_MS, easing: Easing.linear })))
    gather.set(
      withDelay(INTRO_GATHER_AT, withTiming(1, { duration: INTRO_GATHER_MS, easing: Easing.inOut(Easing.cubic) })),
    )
  }, [motion, letters, flip, gather, values])

  const leave = useCallback(() => {
    if (leaving) return
    setLeaving(true)
    const handoff = { duration: INTRO_HANDOFF_MS, easing: Easing.inOut(Easing.cubic) }
    if (motion) {
      // Skipped early: finish the flip and the gathering quickly first.
      flip.set(withTiming(1, { duration: 200 }))
      gather.set(withTiming(1, { duration: 300 }))
      values.show.set(withDelay(250, withTiming(1, { duration: 250 })))
      values.pose.set(withDelay(450, withTiming(1, handoff)))
      appFade.set(withDelay(450, withTiming(1, handoff)))
    } else {
      appFade.set(withTiming(1, handoff))
    }
    overlay.set(
      withDelay(
        motion ? 450 : 0,
        withTiming(0, { duration: 300 }, (done) => {
          if (done) runOnJS(onDone)()
        }),
      ),
    )
  }, [leaving, motion, flip, gather, values, appFade, overlay, onDone])

  useEffect(() => {
    const id = setTimeout(leave, Math.max(0, introEndMs(readyAt) - (Date.now() - start)))
    return () => clearTimeout(id)
  }, [leave, readyAt, start])

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlay.value }))

  // The ring as it stands centred in the intro (see SpaceBackground's IntroRing).
  const { ringH } = ringLayout(width, height)
  const n = isLowEnd() ? RING_COINS_LITE : RING_MAX
  const ring = RING_COINS.slice(0, n)
  const caps = ring.map((c) => c.marketCapUsd)
  const frame = ringFrame(width, ringH)
  const letterSize = Math.min(width / 6.5, 72)

  return (
    <Animated.View style={[StyleSheet.absoluteFill, overlayStyle]} testID="intro">
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => {
          if (canSkipIntro(Date.now() - start)) leave()
        }}
        accessibilityRole="button"
        accessibilityLabel="Orbit. Tap to continue"
      >
        {INTRO_WORD.split('').map((ch, j) => {
          const i = letterRingIndex(j, n)
          const k = coinSizeOf(caps[i], caps)
          return (
            <LetterCoin
              key={j}
              ch={ch}
              j={j}
              coin={ring[i]!}
              phase={(i / n) * Math.PI * 2}
              spin={coinSpin(i)}
              k={k}
              letterSize={letterSize}
              frame={frame}
              cx={width / 2}
              cy={height / 2}
              motion={motion}
              letters={letters}
              flip={flip}
              gather={gather}
              clock={clock}
            />
          )
        })}
      </Pressable>
    </Animated.View>
  )
}

function LetterCoin({
  ch,
  j,
  coin,
  phase,
  spin,
  k,
  letterSize,
  frame,
  cx,
  cy,
  motion,
  letters,
  flip,
  gather,
  clock,
}: {
  ch: string
  j: number
  coin: { symbol: string; image: string }
  phase: number
  spin: { k: number; phase: number }
  k: number
  letterSize: number
  frame: ReturnType<typeof ringFrame>
  cx: number
  cy: number
  motion: boolean
  letters: SharedValue<number>
  flip: SharedValue<number>
  gather: SharedValue<number>
  clock: SharedValue<number>
}) {
  const S = INTRO_RING_SCALE
  const coinBox = S * frame.size * k
  const lx = cx + (j - (INTRO_WORD.length - 1) / 2) * letterSize * 1.12
  // This letter's share of the flip (they turn one after another).
  const local = (f: number) => {
    'worklet'
    return clamp01(f * 1.6 - j * 0.15)
  }
  const letterStyle = useAnimatedStyle(() => {
    const f = local(flip.value)
    return {
      opacity: letters.value * (f < 0.5 ? 1 : 0),
      transform: [{ perspective: 600 }, { rotateY: `${Math.min(90, f * 180)}deg` }],
    }
  })
  const coinStyle = useAnimatedStyle(() => {
    const f = local(flip.value)
    const g = ease(gather.value)
    const a = clock.value + phase
    const pt = orbitPoint(a, frame.rx * S, frame.ry * S, frame.tilt)
    const p = orbitPose(a)
    const x = lx + (cx + pt.x - lx) * g
    const y = cy + pt.y * g
    const scale = (letterSize / coinBox) * (1 - g) + p.scale * g
    return {
      opacity: f < 0.5 ? 0 : 1 - (1 - p.opacity) * g,
      transform: [
        { translateX: x - coinBox / 2 },
        { translateY: y - coinBox / 2 },
        { perspective: 600 },
        { rotateY: `${f < 0.5 ? -90 : -90 + (f - 0.5) * 180}deg` },
        { scale },
      ],
    }
  })
  return (
    <>
      <Animated.View
        style={[
          { position: 'absolute', left: lx - letterSize / 2, top: cy - letterSize * 0.7, width: letterSize },
          letterStyle,
        ]}
      >
        <Text
          style={{
            fontFamily: fonts.display,
            fontSize: letterSize,
            lineHeight: letterSize * 1.4,
            color: palette.text,
            textAlign: 'center',
            textShadowColor: 'rgba(255,90,120,0.55)',
            textShadowRadius: 16,
          }}
        >
          {ch}
        </Text>
      </Animated.View>
      {motion ? (
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: coinBox, height: coinBox }, coinStyle]}>
          <View testID="intro-coin">
            <CoinArt
              symbol={coin.symbol}
              image={coin.image}
              size={coinBox}
              thick={thickOf(k)}
              shine={false}
              turn={{ t: clock, k: spin.k, phase: spin.phase }}
            />
          </View>
        </Animated.View>
      ) : null}
    </>
  )
}
