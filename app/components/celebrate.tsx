import * as Haptics from 'expo-haptics'
import LottieView from 'lottie-react-native'
import { useEffect, useRef, useState } from 'react'
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { CoinArt } from '@/components/chrome-coin'
import { MoonCoin, OrbitFrame, OrbitMoon, PlanetAt, frameFor, phases } from '@/components/orbit'
import { heatTurnMs } from '@/components/planet'
import { fonts, palette } from '@/components/theme'
import { Glow, styles } from '@/components/ui'
import confetti from '@/assets/lottie/confetti.json'
import type { HeatLabel } from '@/lib/api'
import { knownLogo } from '@/lib/known-coins'
import { useMotion } from '@/lib/motion'
import { bezier, lerp, orbitPoint, orbitPose, orbitZ, useOrbitClock, type Pt } from '@/lib/orbit'
import { useHoldRings } from '@/lib/ring-pause'

/**
 * The Orbit shows. A theme is a planet; its safe coins are moons. Capture (the preview): every coin drifts in,
 * the safe ones are caught into orbit, the rest swing past and are flung away. Launch (bought): a USDC coin rises
 * and splits into the moons. Leave orbit (cash out): the moons fall back together into a USDC coin. All use the
 * coin ring's motion (lib/orbit). With reduce motion each shows its end state at once.
 */

const tick = () => void Haptics.selectionAsync().catch(() => undefined)
const thud = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined)

/** How long one orbit takes in the shows (faster than the cards, slower than a spin). */
const SHOW_TURN_MS = 16_000
const CAPTURE_GAP_MS = 380

/** "4 moons" / "1 moon". */
export const moonCount = (n: number) => `${n} ${n === 1 ? 'moon' : 'moons'}`
/** "Your AI orbit: 4 moons". */
export const orbitLabel = (name: string | null | undefined, n: number) =>
  `${name ? `Your ${name} orbit` : 'Your orbit'}: ${moonCount(n)}`
/** The success line: "You're in orbit: AI, 4 moons". */
export const launchLabel = (name: string | null | undefined, n: number) =>
  `You’re in orbit: ${name ? `${name}, ` : ''}${moonCount(n)}`

/** The latest `fn`, for animation callbacks that must not restart their animation when it changes. */
function useLatest<T>(fn: T) {
  const ref = useRef(fn)
  useEffect(() => {
    ref.current = fn
  })
  return ref
}

function useWidth() {
  const [width, setWidth] = useState(0)
  return [width, (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))] as const
}

/** Crimson confetti (Lottie), once. */
export function Confetti() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="confetti">
      <LottieView source={confetti} autoPlay loop={false} style={{ flex: 1 }} resizeMode="cover" />
    </View>
  )
}

// --- Capture (preview) ---

/** A safe coin drifting in from off-screen on a curve, slowing down, and locking into its orbit slot. */
function CapturedMoon({
  coin,
  phase,
  t,
  frame,
  from,
  bend,
  delay,
  onLock,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  from: Pt
  bend: Pt
  delay: number
  onLock: () => void
}) {
  const p = useSharedValue(0)
  const lock = useLatest(onLock)
  useEffect(() => {
    const locked = () => lock.current()
    p.set(
      withDelay(
        delay,
        withTiming(1, { duration: 1500, easing: Easing.out(Easing.cubic) }, (done) => {
          if (done) runOnJS(locked)()
        }),
      ),
    )
  }, [p, delay, lock])
  const { cx, cy, rx, ry, tilt, size } = frame
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const pose = orbitPose(a)
    const e = p.value
    const pos = bezier(from, bend, orbitPoint(a, rx, ry, tilt), e)
    return {
      zIndex: e > 0.97 ? orbitZ(a) : 95,
      opacity: lerp(1, pose.opacity, e),
      transform: [
        { translateX: pos.x },
        { translateY: pos.y },
        { scale: lerp(1.05, pose.scale, e) },
        { scaleX: lerp(1, pose.turn, e) },
      ],
    }
  })
  return (
    <Animated.View
      style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}
      accessibilityLabel={`${coin.symbol} in orbit`}
    >
      <CoinArt symbol={coin.symbol} image={coin.image ?? knownLogo(coin.symbol)} size={size} />
    </Animated.View>
  )
}

/** A coin that couldn't hold orbit: swings past the planet, spinning, and is flung off with its reason fading. */
function FlungCoin({
  coin,
  reason,
  frame,
  from,
  bend,
  to,
  delay,
}: {
  coin: MoonCoin
  reason: string
  frame: OrbitFrame
  from: Pt
  bend: Pt
  to: Pt
  delay: number
}) {
  const q = useSharedValue(0)
  useEffect(() => {
    // Slow while it passes the planet, fast as it's thrown out.
    q.set(withDelay(delay, withTiming(1, { duration: 2600, easing: Easing.bezier(0.2, 0.7, 0.85, 0.3) })))
  }, [q, delay])
  const { cx, cy, size } = frame
  const s = size * 0.8
  const style = useAnimatedStyle(() => {
    const pos = bezier(from, bend, to, q.value)
    return {
      opacity: q.value > 0 && q.value < 1 ? 1 : 0,
      transform: [{ translateX: pos.x }, { translateY: pos.y }],
    }
  })
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${q.value * 540}deg` }] }))
  const tag = useAnimatedStyle(() => ({
    opacity: q.value < 0.12 ? q.value / 0.12 : q.value > 0.62 ? Math.max(0, (1 - q.value) / 0.38) : 1,
  }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: cx - s / 2, top: cy - s / 2, zIndex: 96, alignItems: 'center' }, style]}
    >
      <Animated.View style={spin}>
        <CoinArt symbol={coin.symbol} image={coin.image ?? knownLogo(coin.symbol)} size={s} finish="dark" />
      </Animated.View>
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: s * 0.92,
            width: 190,
            backgroundColor: 'rgba(20,4,6,0.9)',
            borderColor: 'rgba(255,107,129,0.45)',
            borderWidth: 1,
            borderRadius: 10,
            paddingHorizontal: 8,
            paddingVertical: 4,
          },
          tag,
        ]}
      >
        <Text style={{ color: palette.crimsonInk, fontFamily: fonts.bodySemi, fontSize: 11 }} numberOfLines={2}>
          {coin.symbol}: {reason}
        </Text>
      </Animated.View>
    </Animated.View>
  )
}

/**
 * The preview: every coin of the theme drifts in. Safe coins curve in, slow and lock into a tilted orbit around
 * the planet (a haptic tick each); coins that failed swing past and are flung off-screen with their reason. The
 * full list of reasons stays readable underneath.
 */
export function OrbitCapture({
  id,
  name,
  moons,
  rejected = [],
  height = 300,
  heat,
}: {
  id: string
  name: string
  heat?: HeatLabel
  moons: (MoonCoin & { caption?: string })[]
  rejected?: (MoonCoin & { reason: string })[]
  height?: number
}) {
  const motion = useMotion()
  useHoldRings(motion)
  const [width, onLayout] = useWidth()
  const t = useOrbitClock({ turnMs: heatTurnMs(SHOW_TURN_MS, heat) })
  const frame = width > 0 ? frameFor(width, height, moons.length) : null
  const ph = phases(moons.length)
  const flung = rejected.slice(0, 6)
  return (
    <View style={{ gap: 12 }}>
      <View
        testID="orbit-capture"
        onLayout={onLayout}
        style={{ height, overflow: 'hidden', marginHorizontal: -8 }}
        accessibilityLabel={`${orbitLabel(name, moons.length)}. ${rejected.length} couldn't hold orbit.`}
      >
        <Glow opacity={0.6} />
        {frame ? (
          <>
            <PlanetAt frame={frame} id={id} name={name} heat={heat} />
            {moons.map((m, i) => {
              const side = i % 2 ? 1 : -1
              return motion ? (
                <CapturedMoon
                  key={`${m.symbol}${i}`}
                  coin={m}
                  phase={ph[i]!}
                  t={t}
                  frame={frame}
                  from={{ x: side * (width / 2 + frame.size), y: -height * 0.32 + ((i * 47) % 90) }}
                  bend={{ x: side * frame.rx * 0.15, y: side * frame.ry * 3 }}
                  delay={250 + i * CAPTURE_GAP_MS}
                  onLock={tick}
                />
              ) : (
                <OrbitMoon
                  key={`${m.symbol}${i}`}
                  coin={m}
                  phase={ph[i]!}
                  t={t}
                  frame={frame}
                  shine={false}
                  label={`${m.symbol} in orbit`}
                />
              )
            })}
            {motion
              ? flung.map((r, j) => {
                  const side = j % 2 ? 1 : -1
                  const lift = frame.ry + frame.size * 0.9
                  return (
                    <FlungCoin
                      key={`${r.symbol}${j}`}
                      coin={r}
                      reason={r.reason}
                      frame={frame}
                      from={{ x: -side * (width / 2 + frame.size), y: side * height * 0.3 }}
                      bend={{ x: 0, y: -side * lift }}
                      to={{ x: side * (width / 2 + frame.size * 2), y: -side * height * 0.55 }}
                      delay={250 + moons.length * CAPTURE_GAP_MS + j * 650}
                    />
                  )
                })
              : null}
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
        {moons.map((m, i) =>
          m.caption ? (
            <Text key={`${m.symbol}${i}`} style={[styles.muted, { color: palette.text }]}>
              {m.symbol} <Text style={styles.muted}>{m.caption}</Text>
            </Text>
          ) : null,
        )}
      </View>
      {rejected.length ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.label, { color: palette.text2 }]}>COULDN’T HOLD ORBIT</Text>
          {rejected.map((c, i) => (
            <View
              key={`${c.symbol}${i}`}
              style={[styles.row, { flexWrap: 'nowrap', opacity: 0.85 }]}
              accessibilityLabel={`${c.symbol} couldn't hold orbit: ${c.reason}`}
            >
              <CoinArt symbol={c.symbol} image={c.image ?? knownLogo(c.symbol)} size={34} finish="dark" />
              <View style={{ flexShrink: 1 }}>
                <Text style={[styles.body, { color: palette.text2, fontFamily: fonts.bodySemi }]}>{c.symbol}</Text>
                <Text style={styles.muted}>{c.reason}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

// --- Launch (bought) and Leave orbit (cash out) ---

/** A moon splitting off the USDC coin and settling into its orbit. */
function LaunchedMoon({
  coin,
  phase,
  t,
  frame,
  from,
  delay,
  onSettle,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  from: Pt
  delay: number
  onSettle: () => void
}) {
  const p = useSharedValue(0)
  const settle = useLatest(onSettle)
  useEffect(() => {
    const settled = () => settle.current()
    p.set(
      withDelay(
        delay,
        withTiming(1, { duration: 1100, easing: Easing.out(Easing.cubic) }, (done) => {
          if (done) runOnJS(settled)()
        }),
      ),
    )
  }, [p, delay, settle])
  const { cx, cy, rx, ry, tilt, size } = frame
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const pose = orbitPose(a)
    const target = orbitPoint(a, rx, ry, tilt)
    const e = p.value
    const pos = bezier(from, { x: target.x * 1.5, y: from.y - ry * 2.5 }, target, e)
    return {
      zIndex: e > 0.97 ? orbitZ(a) : 95,
      opacity: e > 0 ? lerp(1, pose.opacity, e) : 0,
      transform: [
        { translateX: pos.x },
        { translateY: pos.y },
        { scale: lerp(0.45, pose.scale, e) },
        { scaleX: lerp(1, pose.turn, e) },
      ],
    }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}>
      <CoinArt symbol={coin.symbol} image={coin.image ?? knownLogo(coin.symbol)} size={size} />
    </Animated.View>
  )
}

/** A moon breaking orbit and falling into the USDC coin. */
function LeavingMoon({
  coin,
  phase,
  t,
  frame,
  to,
  delay,
  onMerge,
}: {
  coin: MoonCoin
  phase: number
  t: SharedValue<number>
  frame: OrbitFrame
  to: Pt
  delay: number
  onMerge: () => void
}) {
  const q = useSharedValue(0)
  const merge = useLatest(onMerge)
  useEffect(() => {
    const merged = () => merge.current()
    q.set(
      withDelay(
        delay,
        withTiming(1, { duration: 850, easing: Easing.in(Easing.cubic) }, (done) => {
          if (done) runOnJS(merged)()
        }),
      ),
    )
  }, [q, delay, merge])
  const { cx, cy, rx, ry, tilt, size } = frame
  const style = useAnimatedStyle(() => {
    const a = t.value + phase
    const pose = orbitPose(a)
    const start = orbitPoint(a, rx, ry, tilt)
    const e = q.value
    const pos = bezier(start, { x: start.x * 0.4, y: start.y - ry * 2 }, to, e)
    return {
      zIndex: e > 0.02 ? 95 : orbitZ(a),
      opacity: e >= 1 ? 0 : lerp(pose.opacity, 1, e),
      transform: [
        { translateX: pos.x },
        { translateY: pos.y },
        { scale: lerp(pose.scale, 0.4, e) },
        { scaleX: lerp(pose.turn, 1, e) },
      ],
    }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2 }, style]}>
      <CoinArt symbol={coin.symbol} image={coin.image ?? knownLogo(coin.symbol)} size={size} />
    </Animated.View>
  )
}

/**
 * "Launch": a USDC coin rises from the bottom and splits into the moons, which settle into orbit around the
 * theme's planet (a tick each) and keep circling; then confetti and `label`. `direction="out"` is "Leave orbit":
 * the moons break orbit one by one and merge back into a USDC coin.
 */
export function OrbitLaunch({
  id,
  name,
  moons,
  label,
  direction = 'in',
  height = 340,
  heat,
}: {
  id: string
  name: string
  heat?: HeatLabel
  moons: MoonCoin[]
  label: string
  direction?: 'in' | 'out'
  height?: number
}) {
  const motion = useMotion()
  useHoldRings(motion)
  const [width, onLayout] = useWidth()
  const t = useOrbitClock({ turnMs: heatTurnMs(SHOW_TURN_MS, heat) })
  const n = moons.length
  const [moved, setMoved] = useState(motion ? 0 : n)
  const done = moved >= n
  // The USDC coin: rises in and splits (launch), or fills up as the moons merge (leave).
  const rise = useSharedValue(motion && direction === 'in' ? 0 : 1)
  const split = useSharedValue(motion || direction === 'out' ? 0 : 1)
  const bounce = useSharedValue(1)
  useEffect(() => {
    if (!motion || direction !== 'in') return
    rise.set(withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }))
    split.set(withDelay(750, withTiming(1, { duration: 500 })))
  }, [motion, direction, rise, split])

  const step = () => {
    tick()
    if (direction === 'out') {
      bounce.set(withSequence(withTiming(1.14, { duration: 90 }), withSpring(1, { damping: 5, stiffness: 240 })))
    }
    setMoved((k) => {
      if (k + 1 === n) thud()
      return k + 1
    })
  }

  const boxH = height - 50
  const frame = width > 0 ? frameFor(width, boxH, n) : null
  const ph = phases(n)
  const usdcSize = frame ? frame.size * 1.15 : 60
  const usdcAt: Pt = { x: 0, y: boxH * 0.36 }
  const filled = direction === 'out' ? (n ? moved / n : 1) : 1
  const usdcStyle = useAnimatedStyle(() => {
    const y = lerp(boxH / 2 + usdcSize, usdcAt.y, rise.value)
    return {
      opacity: direction === 'in' ? 1 - split.value : 0.3 + 0.7 * filled,
      transform: [{ translateY: y }, { scale: direction === 'in' ? 1 - 0.85 * split.value : bounce.value }],
    }
  })

  return (
    <View
      testID="orbit-launch"
      onLayout={onLayout}
      style={{ height, overflow: 'hidden' }}
      accessibilityLiveRegion="polite"
      accessibilityLabel={done ? label : undefined}
    >
      <Glow opacity={0.6} style={{ bottom: 50 }} />
      {frame ? (
        <>
          <PlanetAt frame={frame} id={id} name={name} heat={heat} />
          {moons.map((m, i) => {
            const key = `${m.symbol}${i}`
            if (!motion) {
              return direction === 'in' ? (
                <OrbitMoon key={key} coin={m} phase={ph[i]!} t={t} frame={frame} shine={false} />
              ) : null
            }
            return direction === 'in' ? (
              <LaunchedMoon
                key={key}
                coin={m}
                phase={ph[i]!}
                t={t}
                frame={frame}
                from={usdcAt}
                delay={800 + i * 170}
                onSettle={step}
              />
            ) : (
              <LeavingMoon
                key={key}
                coin={m}
                phase={ph[i]!}
                t={t}
                frame={frame}
                to={usdcAt}
                delay={500 + i * 480}
                onMerge={step}
              />
            )
          })}
          {direction === 'out' || motion ? (
            <Animated.View
              accessibilityLabel={direction === 'out' ? 'USDC coin' : undefined}
              style={[
                { position: 'absolute', left: frame.cx - usdcSize / 2, top: frame.cy - usdcSize / 2, zIndex: 97 },
                usdcStyle,
              ]}
            >
              <CoinArt symbol="USDC" image={knownLogo('USDC')} size={usdcSize} />
            </Animated.View>
          ) : null}
        </>
      ) : null}
      {done ? (
        <Animated.Text
          entering={motion ? FadeIn.duration(400) : undefined}
          style={[
            styles.title,
            { position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center', fontSize: 22 },
          ]}
        >
          {label}
        </Animated.Text>
      ) : null}
      {done && motion && direction === 'in' ? <Confetti /> : null}
    </View>
  )
}
