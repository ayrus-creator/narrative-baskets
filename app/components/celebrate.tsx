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
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, {
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinear,
  Path,
  Polygon,
  RadialGradient,
  Stop,
} from 'react-native-svg'
import { ChromeCoin, CoinStack, LockBadge } from '@/components/chrome-coin'
import { fonts, palette } from '@/components/theme'
import { Glow, styles } from '@/components/ui'
import { useMotion } from '@/lib/motion'
import { useHoldRings } from '@/lib/ring-pause'
import confetti from '@/assets/lottie/confetti.json'

/** Celebrations: the preview's "achievement badge" reveal, and coins flying into (or out of) the basket. */

export interface CelebrationCoin {
  symbol: string
  image?: string | null
}

const tick = () => void Haptics.selectionAsync().catch(() => undefined)
const thud = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined)

const REVEAL_GAP_MS = 380

/** "4 coins are in your AI basket" ("1 coin is in your basket" without a name). */
export const basketLabel = (n: number, name?: string | null) =>
  `${n} ${n === 1 ? 'coin is' : 'coins are'} in your ${name ? `${name} ` : ''}basket`

// --- Badge reveal ---

/** Light rays behind an unlocked coin: 12 tapered rays, slowly turning. */
function Rays({ size }: { size: number }) {
  const turn = useSharedValue(0)
  useEffect(() => {
    turn.set(withRepeat(withTiming(360, { duration: 16000, easing: Easing.linear }), -1))
  }, [turn])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  const r = size / 2
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="ray" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0.2" stopColor={palette.warm2} stopOpacity={0.9} />
            <Stop offset="1" stopColor={palette.crimson} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <G>
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2
            const w = 0.09
            const p = (ang: number, d: number) => `${r + Math.cos(ang) * d},${r + Math.sin(ang) * d}`
            return <Polygon key={i} points={`${r},${r} ${p(a - w, r)} ${p(a + w, r)}`} fill="url(#ray)" />
          })}
        </G>
      </Svg>
    </Animated.View>
  )
}

/** Eight sparks flying out and fading when a coin unlocks. */
function Burst({ size, at }: { size: number; at: number }) {
  const p = useSharedValue(0)
  useEffect(() => {
    p.set(withDelay(at, withTiming(1, { duration: 650, easing: Easing.out(Easing.quad) })))
  }, [p, at])
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size }}>
      {Array.from({ length: 8 }, (_, i) => (
        <Spark key={i} p={p} angle={(i / 8) * Math.PI * 2 + 0.3} size={size} />
      ))}
    </View>
  )
}

function Spark({ p, angle, size }: { p: { value: number }; angle: number; size: number }) {
  const style = useAnimatedStyle(() => {
    const d = (size * 0.25 + size * 0.3 * p.value) * (p.value > 0 ? 1 : 0)
    return {
      opacity: p.value > 0 && p.value < 1 ? 1 - p.value : 0,
      transform: [{ translateX: Math.cos(angle) * d }, { translateY: Math.sin(angle) * d }],
    }
  })
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: size / 2 - 3,
          top: size / 2 - 3,
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: palette.warm2,
        },
        style,
      ]}
    />
  )
}

/** One badge: dark metal that turns to chrome at `at` ms, with rays, a pop and a burst. */
function UnlockCoin({ coin, size, at, motion }: { coin: CelebrationCoin; size: number; at: number; motion: boolean }) {
  const lit = useSharedValue(motion ? 0 : 1)
  const pop = useSharedValue(1)
  const [rays, setRays] = useState(!motion)
  useEffect(() => {
    if (!motion) return
    lit.set(
      withDelay(
        at,
        withTiming(1, { duration: 420 }, (done) => {
          if (done) {
            runOnJS(tick)()
            runOnJS(setRays)(true)
          }
        }),
      ),
    )
    pop.set(
      withDelay(at, withSequence(withSpring(1.18, { damping: 6, stiffness: 260 }), withSpring(1, { damping: 12 }))),
    )
  }, [lit, pop, at, motion])
  const chrome = useAnimatedStyle(() => ({ opacity: lit.value, transform: [{ scale: pop.value }] }))
  const box = size * 1.9
  return (
    <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
      {rays ? (
        <Animated.View
          entering={motion ? FadeIn.duration(500) : undefined}
          style={{ position: 'absolute', opacity: 0.55 }}
        >
          <Rays size={box} />
        </Animated.View>
      ) : null}
      <ChromeCoin symbol={coin.symbol} image={coin.image} size={size} finish="dark" />
      <Animated.View style={[{ position: 'absolute' }, chrome]}>
        <ChromeCoin symbol={coin.symbol} image={coin.image} size={size} delay={at} />
      </Animated.View>
      {motion ? <Burst size={box} at={at + 200} /> : null}
    </View>
  )
}

/**
 * The preview as an "achievement" reveal: the basket's coins start dark and unlock into chrome one by one;
 * coins left out stay dark with a padlock and the reason.
 */
export function BadgeReveal({
  coins,
  locked = [],
  size = 54,
}: {
  coins: (CelebrationCoin & { caption?: string })[]
  locked?: (CelebrationCoin & { reason: string })[]
  size?: number
}) {
  const motion = useMotion()
  useHoldRings(motion)
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: 4 }}>
        {coins.map((c, i) => (
          <View
            key={`${c.symbol}${i}`}
            style={{ alignItems: 'center', width: '33%' }}
            accessibilityLabel={`${c.symbol} unlocked`}
          >
            <UnlockCoin coin={c} size={size} at={300 + i * REVEAL_GAP_MS} motion={motion} />
            <Text style={[styles.h2, { fontSize: 15, marginTop: -size * 0.3 }]}>{c.symbol}</Text>
            {c.caption ? <Text style={styles.muted}>{c.caption}</Text> : null}
          </View>
        ))}
      </View>
      {locked.length ? (
        <View style={{ gap: 10 }}>
          {locked.map((c, i) => (
            <View
              key={`${c.symbol}${i}`}
              style={[styles.row, { flexWrap: 'nowrap', opacity: 0.85 }]}
              accessibilityLabel={`${c.symbol} locked: ${c.reason}`}
            >
              <View>
                <ChromeCoin symbol={c.symbol} image={c.image} size={34} finish="dark" />
                <LockBadge size={15} />
              </View>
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

// --- Basket, flights, confetti ---

/** The glossy crimson basket with a chrome rim. `part`: the inside (drawn behind coins) or the body (in front). */
function BasketArt({ width, part }: { width: number; part: 'back' | 'front' }) {
  const h = width * 0.72
  const rimY = width * 0.16
  const rx = width * 0.48
  const ry = width * 0.12
  const cx = width / 2
  if (part === 'back') {
    return (
      <Svg width={width} height={h}>
        <Ellipse cx={cx} cy={rimY} rx={rx} ry={ry} fill="#1A0306" />
      </Svg>
    )
  }
  const body = `M ${cx - rx} ${rimY} L ${cx - rx * 0.74} ${h - 4} Q ${cx} ${h + 8} ${cx + rx * 0.74} ${h - 4} L ${cx + rx} ${rimY} Q ${cx} ${rimY + ry * 2.2} ${cx - rx} ${rimY} Z`
  return (
    <Svg width={width} height={h + 10}>
      <Defs>
        <SvgLinear id="bBody" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={palette.crimson2} />
          <Stop offset="0.5" stopColor={palette.crimson} />
          <Stop offset="1" stopColor={palette.wine} />
        </SvgLinear>
        <SvgLinear id="bRim" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#5D6067" />
          <Stop offset="0.3" stopColor="#FFFFFF" />
          <Stop offset="0.7" stopColor="#A5A9B0" />
          <Stop offset="1" stopColor="#3A3C41" />
        </SvgLinear>
        <SvgLinear id="bGloss" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.35} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </SvgLinear>
      </Defs>
      <Path d={body} fill="url(#bBody)" />
      {/* Weave */}
      {[0.25, 0.42, 0.59, 0.76].map((f) => (
        <Path
          key={f}
          d={`M ${cx - rx * (1 - f * 0.3)} ${rimY + (h - rimY) * f} Q ${cx} ${rimY + (h - rimY) * f + ry * 1.4} ${cx + rx * (1 - f * 0.3)} ${rimY + (h - rimY) * f}`}
          stroke="#000"
          strokeOpacity={0.22}
          strokeWidth={1.5}
          fill="none"
        />
      ))}
      <Path
        d={`M ${cx - rx * 0.8} ${rimY + ry * 1.2} Q ${cx - rx * 0.6} ${h * 0.6} ${cx - rx * 0.55} ${h - 10}`}
        stroke="url(#bGloss)"
        strokeWidth={6}
        fill="none"
        strokeLinecap="round"
      />
      <Path
        d={`M ${cx - rx} ${rimY} Q ${cx} ${rimY + ry * 2.2} ${cx + rx} ${rimY}`}
        stroke="url(#bRim)"
        strokeWidth={5}
        fill="none"
      />
    </Svg>
  )
}

/** One coin flying along an arc from (x0, y0) to (x1, y1), shrinking into the target. */
function FlyingCoin({
  coin,
  from,
  to,
  delay,
  size,
  onArrive,
}: {
  coin: CelebrationCoin
  from: { x: number; y: number }
  to: { x: number; y: number }
  delay: number
  size: number
  onArrive: () => void
}) {
  const p = useSharedValue(0)
  // Fly once: the latest onArrive via a ref, so re-renders (each landing) don't restart the flight.
  const arriveRef = useRef(onArrive)
  useEffect(() => {
    arriveRef.current = onArrive
  })
  useEffect(() => {
    const landed = () => arriveRef.current()
    p.set(
      withDelay(
        delay,
        withTiming(1, { duration: 760, easing: Easing.inOut(Easing.quad) }, (done) => {
          if (done) runOnJS(landed)()
        }),
      ),
    )
  }, [p, delay])
  const style = useAnimatedStyle(() => {
    const x = from.x + (to.x - from.x) * p.value
    const y = from.y + (to.y - from.y) * p.value - 110 * Math.sin(Math.PI * p.value)
    return {
      opacity: p.value > 0.96 ? (1 - p.value) * 25 : 1,
      transform: [
        { translateX: x - size / 2 },
        { translateY: y - size / 2 },
        { scale: 1 - 0.4 * p.value },
        { rotate: `${p.value * 300}deg` },
      ],
    }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, style]}>
      <ChromeCoin symbol={coin.symbol} image={coin.image} size={size} shine={false} />
    </Animated.View>
  )
}

/** Crimson confetti (Lottie), once. */
export function Confetti() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="confetti">
      <LottieView source={confetti} autoPlay loop={false} style={{ flex: 1 }} resizeMode="cover" />
    </View>
  )
}

/**
 * "Coins into your basket": the coins fly in arcs and drop into the basket with a haptic tick each, the basket
 * bounces, then confetti and `label`. `direction="out"` is the cash out: the coins fly out of the basket into
 * a USDC coin. With reduce motion it shows the end state at once.
 */
export function CoinFlight({
  coins,
  label,
  direction = 'in',
}: {
  coins: CelebrationCoin[]
  label: string
  direction?: 'in' | 'out'
}) {
  const motion = useMotion()
  useHoldRings(motion)
  const [width, setWidth] = useState(0)
  const [landed, setLanded] = useState(motion ? 0 : coins.length)
  const bounce = useSharedValue(1)
  const done = landed >= coins.length
  const H = 340
  const basketW = Math.min(220, width * 0.62)
  const basketTop = H - basketW * 0.72 - 24
  const mouth = { x: width / 2, y: basketTop + basketW * 0.16 }
  const top = (i: number) => ({ x: (width / (coins.length + 1)) * (i + 1), y: 46 })
  const usdc = { x: width / 2, y: 58 }

  const arrive = () => {
    tick()
    bounce.set(
      withSequence(
        withTiming(direction === 'in' ? 0.93 : 1.12, { duration: 90 }),
        withSpring(1, { damping: 5, stiffness: 240 }),
      ),
    )
    setLanded((n) => {
      if (n + 1 === coins.length) thud()
      return n + 1
    })
  }
  const bounceStyle = useAnimatedStyle(() => ({ transform: [{ scale: bounce.value }] }))
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width))

  return (
    <View
      testID="coin-flight"
      style={{ height: H + 60 }}
      onLayout={onLayout}
      accessibilityLiveRegion="polite"
      accessibilityLabel={done ? label : undefined}
    >
      <Glow opacity={0.6} style={{ top: H * 0.3 }} />
      {width > 0 ? (
        <>
          {direction === 'in' ? (
            <>
              <Animated.View
                style={[{ position: 'absolute', left: (width - basketW) / 2, top: basketTop }, bounceStyle]}
              >
                <BasketArt width={basketW} part="back" />
              </Animated.View>
              {motion ? (
                coins.map((c, i) => (
                  <FlyingCoin
                    key={i}
                    coin={c}
                    from={top(i)}
                    to={mouth}
                    delay={350 + i * 320}
                    size={46}
                    onArrive={arrive}
                  />
                ))
              ) : (
                <View style={{ position: 'absolute', left: 0, right: 0, top: basketTop - 40, alignItems: 'center' }}>
                  <CoinStack coins={coins} size={44} max={6} />
                </View>
              )}
              <Animated.View
                style={[{ position: 'absolute', left: (width - basketW) / 2, top: basketTop }, bounceStyle]}
              >
                <BasketArt width={basketW} part="front" />
              </Animated.View>
            </>
          ) : (
            <>
              <Animated.View style={[{ position: 'absolute', left: width / 2 - 42, top: usdc.y - 42 }, bounceStyle]}>
                <ChromeCoin symbol="USDC" size={84} spin={done} />
              </Animated.View>
              <View style={{ position: 'absolute', left: (width - basketW) / 2, top: basketTop }}>
                <BasketArt width={basketW} part="back" />
              </View>
              {motion
                ? coins.map((c, i) => (
                    <FlyingCoin
                      key={i}
                      coin={c}
                      from={mouth}
                      to={usdc}
                      delay={350 + i * 320}
                      size={46}
                      onArrive={arrive}
                    />
                  ))
                : null}
              <View style={{ position: 'absolute', left: (width - basketW) / 2, top: basketTop }}>
                <BasketArt width={basketW} part="front" />
              </View>
            </>
          )}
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
      {done && motion ? <Confetti /> : null}
    </View>
  )
}
