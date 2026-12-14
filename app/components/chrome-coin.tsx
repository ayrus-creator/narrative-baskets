import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useId } from 'react'
import { StyleProp, Text, View, ViewStyle } from 'react-native'
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, {
  Circle,
  Path,
  Rect,
  ClipPath,
  Defs,
  Image as SvgImage,
  LinearGradient as SvgLinear,
  RadialGradient,
  Stop,
  Text as SvgText,
} from 'react-native-svg'
import { fonts } from '@/components/theme'
import { useMotion } from '@/lib/motion'

/** Gradient stops of the two finishes: polished chrome, and dark "locked" metal. */
const FINISH = {
  chrome: {
    rim: ['#FBFBFD', '#9A9DA4', '#2B2C30'],
    bevel: ['#3A3C41', '#C9CCD2', '#FFFFFF'],
    face: ['#FFFFFF', '#E2E4E8', '#A5A9B0', '#5D6067'],
    emboss: { dark: '#4B4E55', light: '#FFFFFF', ink: '#7A7E86' },
  },
  dark: {
    rim: ['#4A4A50', '#232327', '#0B0B0D'],
    bevel: ['#0E0E10', '#2C2C31', '#4A4A50'],
    face: ['#3E3E44', '#2A2A2F', '#1B1B1F', '#101013'],
    emboss: { dark: '#08080A', light: '#55555C', ink: '#2E2E33' },
  },
} as const

export type CoinFinish = keyof typeof FINISH

const short = (symbol: string) => symbol.replace(/^\$/, '').slice(0, 4).toUpperCase()

/** The coin face itself (SVG): rim, bevel ring, domed face, and the logo or symbol embossed in the centre. */
export function CoinFace({
  symbol,
  image,
  size,
  finish = 'chrome',
}: {
  symbol: string
  image?: string | null
  size: number
  finish?: CoinFinish
}) {
  const f = FINISH[finish]
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const r = size / 2
  const label = short(symbol)
  const fontSize = size * (label.length <= 3 ? 0.27 : 0.21)
  return (
    <Svg width={size} height={size}>
      <Defs>
        <SvgLinear id={`rim${id}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={f.rim[0]} />
          <Stop offset="0.5" stopColor={f.rim[1]} />
          <Stop offset="1" stopColor={f.rim[2]} />
        </SvgLinear>
        <SvgLinear id={`bev${id}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={f.bevel[0]} />
          <Stop offset="0.55" stopColor={f.bevel[1]} />
          <Stop offset="1" stopColor={f.bevel[2]} />
        </SvgLinear>
        <RadialGradient id={`face${id}`} cx="36%" cy="30%" rx="75%" ry="75%">
          <Stop offset="0" stopColor={f.face[0]} />
          <Stop offset="0.35" stopColor={f.face[1]} />
          <Stop offset="0.72" stopColor={f.face[2]} />
          <Stop offset="1" stopColor={f.face[3]} />
        </RadialGradient>
        <ClipPath id={`clip${id}`}>
          <Circle cx={r} cy={r} r={r * 0.5} />
        </ClipPath>
      </Defs>
      <Circle cx={r} cy={r} r={r} fill={`url(#rim${id})`} />
      <Circle cx={r} cy={r} r={r * 0.88} fill={`url(#bev${id})`} />
      <Circle cx={r} cy={r} r={r * 0.8} fill={`url(#face${id})`} />
      {/* Engraved groove: a dark line with a light one just below it. */}
      <Circle
        cx={r}
        cy={r + 0.6}
        r={r * 0.66}
        fill="none"
        stroke={f.emboss.light}
        strokeOpacity={0.45}
        strokeWidth={0.8}
      />
      <Circle cx={r} cy={r} r={r * 0.66} fill="none" stroke={f.emboss.dark} strokeOpacity={0.35} strokeWidth={0.8} />
      {image ? (
        <SvgImage
          href={{ uri: image }}
          x={r * 0.5}
          y={r * 0.5}
          width={r}
          height={r}
          clipPath={`url(#clip${id})`}
          opacity={finish === 'chrome' ? 0.92 : 0.25}
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <>
          <SvgText
            x={r}
            y={r + fontSize * 0.36 + 1}
            fontSize={fontSize}
            fontFamily={fonts.display}
            fontWeight="700"
            textAnchor="middle"
            fill={f.emboss.light}
            fillOpacity={0.8}
          >
            {label}
          </SvgText>
          <SvgText
            x={r}
            y={r + fontSize * 0.36 - 0.6}
            fontSize={fontSize}
            fontFamily={fonts.display}
            fontWeight="700"
            textAnchor="middle"
            fill={f.emboss.dark}
            fillOpacity={0.6}
          >
            {label}
          </SvgText>
          <SvgText
            x={r}
            y={r + fontSize * 0.36}
            fontSize={fontSize}
            fontFamily={fonts.display}
            fontWeight="700"
            textAnchor="middle"
            fill={f.emboss.ink}
          >
            {label}
          </SvgText>
        </>
      )}
    </Svg>
  )
}

/** A specular band that sweeps across the coin every few seconds. */
function Shine({ size, delay }: { size: number; delay: number }) {
  const x = useSharedValue(-size)
  useEffect(() => {
    x.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(size, { duration: 900, easing: Easing.inOut(Easing.quad) }),
          withTiming(size, { duration: 2600 }),
          withTiming(-size, { duration: 0 }),
        ),
        -1,
      ),
    )
    return () => cancelAnimation(x)
  }, [x, size, delay])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { rotate: '20deg' }] }))
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}
    >
      <Animated.View
        style={[
          { position: 'absolute', top: -size * 0.25, left: size * 0.32, width: size * 0.3, height: size * 1.5 },
          style,
        ]}
      >
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </View>
  )
}

/**
 * A liquid-metal coin with the coin's logo or symbol embossed. `spin`: a slow idle 3D turn (scaleX);
 * `shine`: a moving specular sweep. Both are off with reduce motion, and for the dark finish.
 */
export function ChromeCoin({
  symbol,
  image,
  size = 48,
  finish = 'chrome',
  spin = false,
  shine = true,
  delay = 0,
  style,
}: {
  symbol: string
  image?: string | null
  size?: number
  finish?: CoinFinish
  spin?: boolean
  shine?: boolean
  /** Offsets the loops so coins in a row don't move in lockstep. */
  delay?: number
  style?: StyleProp<ViewStyle>
}) {
  const motion = useMotion()
  const turning = spin && motion && finish === 'chrome'
  const t = useSharedValue(0)
  useEffect(() => {
    if (!turning) return
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 7000, easing: Easing.linear }), -1))
    return () => cancelAnimation(t)
  }, [t, turning, delay])
  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 600 }, { scaleX: Math.max(0.06, Math.abs(Math.cos(t.value * Math.PI * 2))) }],
  }))
  return (
    <Animated.View
      accessibilityLabel={`${symbol} coin`}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          boxShadow: finish === 'chrome' ? `0 ${size * 0.08}px ${size * 0.25}px rgba(0,0,0,0.6)` : undefined,
        },
        style,
        turning ? spinStyle : null,
      ]}
    >
      <CoinFace symbol={symbol} image={image} size={size} finish={finish} />
      {shine && motion && finish === 'chrome' ? <Shine size={size} delay={delay} /> : null}
    </Animated.View>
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
            marginLeft: -size * 0.3,
            width: size,
            height: size,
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
