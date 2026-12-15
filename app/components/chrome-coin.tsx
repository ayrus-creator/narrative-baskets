import { Image as CachedImage } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { memo, useEffect, type ComponentProps, type ReactNode } from 'react'
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Path, Rect } from 'react-native-svg'
import { fonts } from '@/components/theme'
import { type CoinTint, useCoinTint } from '@/lib/coin-colors'
import { knownLogo } from '@/lib/known-coins'
import { useMotion } from '@/lib/motion'
import { isLowEnd } from '@/lib/device'
import { useIsScrolling } from '@/lib/scroll-activity'

const LOW_END = isLowEnd()
/**
 * Every coin in the app is one drawn 2.5D metal disc (no bitmap art, no blend modes): a face in the coin's own
 * tint with a raised rim and the logo, a back disc and an edge band between them whose width follows the turn
 * angle, so a turning coin shows its face, then its thick edge, then its face again; and a highlight that sweeps
 * across as it turns. Static coins rest at a slight angle so their rim shows. Transforms only.
 */

/** The coin's diameter within its box (the rest is room for the edge as it turns). */
const DISC = 0.9
/** Edge thickness as a share of the diameter, by size class (see coinSizeOf). */
export const THICK_MIN = 0.1
export const THICK_MAX = 0.17
/** The angle a still coin rests at (radians): enough to show the rim. */
export const REST_ANGLE = 0.42

/** Diameter of the face for a coin of `size`. */
export const faceDiameter = (size: number) => size * DISC

export type CoinFinish = 'chrome' | 'dark'

const short = (symbol: string) => symbol.replace(/^\$/, '').slice(0, 4).toUpperCase()

/** Mixes two "#rrggbb" colours. */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const x = p(a)
  const y = p(b)
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const SILVER = '#B9BDC5'

/** The metal of a coin in its tint (silver without one): face, bevel and edge colours. */
export function metalOf(tint: CoinTint | null) {
  const a = tint?.[0] ?? SILVER
  const b = tint?.[1] ?? a
  return {
    // Chrome: bright sky, the tint, a sharp dark horizon just below the middle, then the ground with a bounce.
    face: [
      mixHex(a, '#FFFFFF', 0.8),
      mixHex(a, '#FFFFFF', 0.12),
      mixHex(b, '#000000', 0.7),
      mixHex(b, '#000000', 0.35),
      mixHex(b, '#FFFFFF', 0.15),
    ] as const,
    well: [mixHex(a, '#FFFFFF', 0.3), mixHex(b, '#000000', 0.55)] as const,
    edge: [mixHex(a, '#FFFFFF', 0.6), mixHex(a, '#000000', 0.2), mixHex(b, '#000000', 0.8)] as const,
    back: mixHex(b, '#000000', 0.72),
  }
}

/** Size of a coin by market cap within its set (log scale): 0.78x for the smallest up to 1.18x for the largest. */
export function coinSizeOf(marketCapUsd: number | null | undefined, all: (number | null | undefined)[]): number {
  const logs = all.filter((m): m is number => m != null && m > 0).map(Math.log10)
  if (marketCapUsd == null || !(marketCapUsd > 0) || logs.length < 2) return 1
  const lo = Math.min(...logs)
  const hi = Math.max(...logs)
  if (hi - lo < 0.05) return 1
  return 0.78 + 0.4 * Math.min(1, Math.max(0, (Math.log10(marketCapUsd) - lo) / (hi - lo)))
}

/** Edge thickness (share of diameter) for a size from coinSizeOf: bigger coins are thicker. */
export const thickOf = (k: number) => THICK_MIN + (THICK_MAX - THICK_MIN) * Math.min(1, Math.max(0, (k - 0.78) / 0.4))

/** What drives a coin's turn: a fixed angle, or a clock (angle = t * k + phase). */
export type CoinTurn = number | { t: SharedValue<number>; k: number; phase: number }

const angleOf = (turn: CoinTurn) => {
  'worklet'
  return typeof turn === 'number' ? turn : turn.t.value * turn.k + turn.phase
}

/** The face: tinted metal, a raised rim (the bevelled well inside), the logo crisp in the middle. */
function Face({
  symbol,
  image,
  d,
  metal,
  children,
}: {
  symbol: string
  image?: string | null
  d: number
  metal: ReturnType<typeof metalOf>
  children?: ReactNode
}) {
  const well = d * 0.8
  const logo = d * 0.6
  return (
    <View
      style={{
        width: d,
        height: d,
        borderRadius: d / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <LinearGradient
        colors={metal.face}
        locations={[0, 0.44, 0.54, 0.8, 1]}
        start={{ x: 0.4, y: 0 }}
        end={{ x: 0.6, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={metal.well}
        start={{ x: 0.15, y: 0.1 }}
        end={{ x: 0.85, y: 0.9 }}
        style={{
          width: well,
          height: well,
          borderRadius: well / 2,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <Text
          style={{
            position: 'absolute',
            color: '#1E2026',
            fontFamily: fonts.display,
            fontSize: logo * (short(symbol).length > 3 ? 0.3 : 0.36),
            textShadowColor: 'rgba(255,255,255,0.7)',
            textShadowOffset: { width: 0, height: 1 },
            textShadowRadius: 0,
          }}
        >
          {short(symbol)}
        </Text>
        {image ? (
          <CachedImage
            source={image}
            cachePolicy="memory-disk"
            recyclingKey={image}
            transition={0}
            style={{ width: logo, height: logo, borderRadius: logo / 2 }}
          />
        ) : null}
      </LinearGradient>
      {children}
    </View>
  )
}

/** Thin ridges across the edge band (the coin's reeding). */
const Reeds = memo(function Reeds({ thick, d }: { thick: number; d: number }) {
  const n = Math.max(6, Math.round(d / 5))
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: 0,
            width: thick,
            top: ((i + 0.5) / n) * d,
            height: 1,
            backgroundColor: 'rgba(0,0,0,0.22)',
          }}
        />
      ))}
    </>
  )
})

/**
 * The 2.5D coin, turning on its own vertical axis by `turn`. Layers: back disc, edge band, face (each squeezed
 * and shifted by the angle), and the sweeping highlight on the face. `shine` off: one less moving layer.
 */
export function CoinArt({
  symbol,
  image,
  size,
  finish = 'chrome',
  turn = REST_ANGLE,
  thick = 0.13,
  shine = true,
  faceChildren,
}: {
  symbol: string
  image?: string | null
  size: number
  finish?: CoinFinish
  turn?: CoinTurn
  /** Edge thickness, as a share of the diameter. */
  thick?: number
  shine?: boolean
  faceChildren?: ReactNode
}) {
  const tint = useCoinTint(symbol, image)
  const metal = metalOf(finish === 'chrome' ? tint : null)
  const d = faceDiameter(size)
  const w = d * thick
  const inset = (size - d) / 2
  const back = useAnimatedStyle(() => {
    const a = angleOf(turn)
    return { transform: [{ translateX: (-w / 2) * Math.sin(a) }, { scaleX: Math.max(0.02, Math.abs(Math.cos(a))) }] }
  })
  const band = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0.001, Math.abs(Math.sin(angleOf(turn)))) }] }))
  const face = useAnimatedStyle(() => {
    const a = angleOf(turn)
    return { transform: [{ translateX: (w / 2) * Math.sin(a) }, { scaleX: Math.max(0.02, Math.abs(Math.cos(a))) }] }
  })
  const box = { position: 'absolute' as const, left: inset, top: inset, width: d, height: d }
  return (
    <View style={{ width: size, height: size }} testID="coin">
      <Animated.View style={[box, { borderRadius: d / 2, backgroundColor: metal.back }, back]} />
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: size / 2 - w / 2,
            top: inset,
            width: w,
            height: d,
            borderRadius: w / 2,
            overflow: 'hidden',
          },
          band,
        ]}
      >
        <LinearGradient
          colors={metal.edge}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Reeds thick={w} d={d} />
      </Animated.View>
      <Animated.View style={[box, face]}>
        <Face symbol={symbol} image={image} d={d} metal={metal}>
          {shine && finish === 'chrome' ? <TurnShine d={d} turn={turn} /> : null}
          {faceChildren}
        </Face>
      </Animated.View>
      {finish === 'dark' ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: inset - w / 2,
            top: inset,
            width: d + w,
            height: d,
            borderRadius: d / 2,
            backgroundColor: '#0B0607',
            opacity: 0.74,
          }}
        />
      ) : null}
    </View>
  )
}

/** The shine band (a soft white stripe) on a face of diameter `d`; the caller animates `style`. */
export function ShineBand({ d, style }: { d: number; style: ComponentProps<typeof Animated.View>['style'] }) {
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', top: -d * 0.25, width: d * 0.4, height: d * 1.5 }, style]}
    >
      <LinearGradient
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ flex: 1 }}
      />
    </Animated.View>
  )
}

/** Light sweeping across the face as the coin turns (brightest at three quarters). */
function TurnShine({ d, turn }: { d: number; turn: CoinTurn }) {
  const style = useAnimatedStyle(() => {
    const a = angleOf(turn)
    const s = Math.sin(a)
    return {
      opacity: 0.25 + 0.75 * Math.abs(s),
      transform: [{ translateX: -s * d * 0.75 + d * 0.3 }, { rotate: '20deg' }],
    }
  })
  return <ShineBand d={d} style={style} />
}

/**
 * A coin on its own (lists, the coin screen). `spin`: a slow turn on its own axis (one turn every 7 s), resting
 * while a list scrolls and with reduce motion. Without it the coin rests at an angle that shows its rim.
 */
export function ChromeCoin({
  symbol,
  image,
  size = 48,
  finish = 'chrome',
  spin = false,
  delay = 0,
  style,
}: {
  symbol: string
  image?: string | null
  size?: number
  finish?: CoinFinish
  spin?: boolean
  shine?: boolean
  /** Offsets the turn so coins in a row don't move in lockstep. */
  delay?: number
  style?: StyleProp<ViewStyle>
}) {
  const motion = useMotion()
  // Low-end phones still hold small coins still while a list scrolls; others keep them turning.
  const scrolling = useIsScrolling() && LOW_END
  const turning = spin && motion && finish === 'chrome'
  const t = useSharedValue(REST_ANGLE)
  useEffect(() => {
    if (!turning || scrolling) return
    const from = t.get()
    t.set(withDelay(delay, withRepeat(withTiming(from + Math.PI * 2, { duration: 7000, easing: Easing.linear }), -1)))
    return () => cancelAnimation(t)
  }, [t, turning, delay, scrolling])
  return (
    <View accessibilityLabel={`${symbol} coin`} style={[{ width: size, height: size }, style]}>
      <CoinArt
        symbol={symbol}
        image={image ?? knownLogo(symbol)}
        size={size}
        finish={finish}
        turn={turning ? { t, k: 1, phase: 0 } : REST_ANGLE}
        shine={turning}
      />
    </View>
  )
}

/** Overlapping coins for a basket ("WIF BONK +2"). */
export function CoinStack({
  coins,
  size = 30,
  max = 5,
}: {
  coins: { symbol: string; image?: string | null }[]
  size?: number
  max?: number
}) {
  const shown = coins.slice(0, max)
  const extra = coins.length - shown.length
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center' }}
      accessibilityLabel={`Coins: ${coins.map((c) => c.symbol).join(', ')}`}
    >
      {shown.map((c, i) => (
        <ChromeCoin
          key={`${c.symbol}${i}`}
          symbol={c.symbol}
          image={c.image}
          size={size}
          delay={i * 450}
          style={{ marginLeft: i === 0 ? 0 : -size * 0.3, zIndex: shown.length - i }}
        />
      ))}
      {extra > 0 ? (
        <View
          style={{
            marginLeft: -size * 0.25,
            width: size * 0.8,
            height: size * 0.8,
            borderRadius: size / 2,
            backgroundColor: '#2A0A0F',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.14)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#F5F0F0', fontFamily: fonts.bodyBold, fontSize: 11 }}>{`+${extra}`}</Text>
        </View>
      ) : null}
    </View>
  )
}

/** A small padlock on a locked (dark) coin's corner. */
export function LockBadge({ size = 18 }: { size?: number }) {
  return (
    <View
      accessibilityLabel="Locked"
      style={{
        position: 'absolute',
        right: -4,
        bottom: -4,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#1A0A0C',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size * 0.55} height={size * 0.6} viewBox="0 0 10 12">
        <Path d="M2.5 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="#DCD7D7" strokeWidth={1.4} fill="none" />
        <Rect x={1} y={5} width={8} height={6.5} rx={1.4} fill="#DCD7D7" />
      </Svg>
    </View>
  )
}
