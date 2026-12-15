import { Image as CachedImage } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useId, type ComponentProps, type ReactNode } from 'react'
import { Image, Platform, StyleProp, Text, View, ViewStyle } from 'react-native'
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
import Svg, { Defs, Image as SvgImage, LinearGradient as SvgGradient, Mask, Path, Rect, Stop } from 'react-native-svg'
import { fonts } from '@/components/theme'
import coinArt from '@/assets/3d/coin/coin.webp'
import { type CoinTint, useCoinTint } from '@/lib/coin-colors'
import { knownLogo } from '@/lib/known-coins'
import { useMotion } from '@/lib/motion'
import { useIsScrolling } from '@/lib/scroll-activity'

/** The photographed chrome coin (assets/3d/coin, made by assets/3d/process-art.mjs), seen at three quarters. */
export const COIN_ART = coinArt

/**
 * Where the coin's flat face sits in the art, as fractions of its square: an ellipse centred at (FX, FY) with
 * radii FRX x FRY, turned FROT degrees. A circle of diameter 2*FRY, turned, squeezed and turned back, fits it.
 */
const FX = 0.47
const FY = 0.5
const FRX = 0.345
const FRY = 0.4
const FROT = 20
const FACE_TRANSFORM = [{ rotate: `${FROT}deg` }, { scaleX: FRX / FRY }, { rotate: `${-FROT}deg` }]

/** Diameter of the face circle for a coin of `size`. */
export const faceDiameter = (size: number) => size * FRY * 2

export type CoinFinish = 'chrome' | 'dark'

const short = (symbol: string) => symbol.replace(/^\$/, '').slice(0, 4).toUpperCase()

/**
 * The coin's face: the token logo (or the symbol) engraved in the middle, clipped to the face; `children` are drawn
 * on the face too (a shine band). Logos are cached in memory and on disk.
 */
function Face({
  symbol,
  image,
  size,
  children,
}: {
  symbol: string
  image?: string | null
  size: number
  children?: ReactNode
}) {
  const d = faceDiameter(size)
  const logo = d * 0.64
  const edge = Math.max(1, d * 0.025)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: size * FX - d / 2,
        top: size * FY - d / 2,
        width: d,
        height: d,
        borderRadius: d / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        transform: FACE_TRANSFORM,
      }}
    >
      {/* The engraved well: a dark upper-left lip and a light lower-right one. */}
      <View
        style={{
          width: logo + edge * 2,
          height: logo + edge * 2,
          borderRadius: logo,
          borderWidth: edge,
          borderTopColor: 'rgba(20,10,12,0.55)',
          borderLeftColor: 'rgba(20,10,12,0.45)',
          borderBottomColor: 'rgba(255,255,255,0.75)',
          borderRightColor: 'rgba(255,255,255,0.6)',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          backgroundColor: '#B9BBC0',
        }}
      >
        <Text
          style={{
            position: 'absolute',
            color: '#2C2E35',
            fontFamily: fonts.display,
            fontSize: logo * (short(symbol).length > 3 ? 0.26 : 0.32),
            textShadowColor: 'rgba(255,255,255,0.8)',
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
        {/* A light varnish over the print (top-left light, bottom-right shade), thin so the logo stays crisp. */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.2)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.1)']}
          locations={[0, 0.5, 1]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
      </View>
      {children}
    </View>
  )
}

/**
 * `mixBlendMode: 'color'` recolours the chrome while keeping its light and shade (Android 10+ / iOS, New
 * Architecture). Without it, a faint wash instead of a flat coloured disc.
 */
const BLEND = Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 29)
const TINT_OPACITY = BLEND ? 0.85 : 0.3

/**
 * The coin's own colour over the chrome art: the art's silhouette in the tint, blended as colour so highlights,
 * shading and the shine stay metal. One colour: the art itself, tinted. Two: a diagonal gradient masked by the
 * art (SOL's purple to teal).
 */
export function TintLayer({ tint, size }: { tint: CoinTint; size: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const box = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size }
  return (
    <View
      pointerEvents="none"
      testID="coin-tint"
      style={[box, { opacity: TINT_OPACITY }, BLEND ? { mixBlendMode: 'color' } : null]}
    >
      {tint.length === 1 ? (
        <Image source={COIN_ART} tintColor={tint[0]} fadeDuration={0} style={{ width: size, height: size }} />
      ) : (
        <Svg width={size} height={size}>
          <Defs>
            <SvgGradient id={`t${uid}`} x1="0" y1="0" x2="1" y2="1">
              {tint.map((c, i) => (
                <Stop key={c} offset={i / (tint.length - 1)} stopColor={c} />
              ))}
            </SvgGradient>
            <Mask id={`m${uid}`}>
              <SvgImage href={COIN_ART} width={size} height={size} />
            </Mask>
          </Defs>
          <Rect width={size} height={size} fill={`url(#t${uid})`} mask={`url(#m${uid})`} />
        </Svg>
      )}
    </View>
  )
}

/**
 * The static coin: the chrome art in the coin's own tint, with the logo engraved. `finish="dark"` lays a dark silhouette of the coin over
 * it (locked coins). Transforms only, no blur: cheap enough for the 10-coin ring.
 */
export function CoinArt({
  symbol,
  image,
  size,
  finish = 'chrome',
  faceChildren,
}: {
  symbol: string
  image?: string | null
  size: number
  finish?: CoinFinish
  faceChildren?: ReactNode
}) {
  const tint = useCoinTint(symbol, image)
  return (
    <View style={{ width: size, height: size }}>
      <Image source={COIN_ART} style={{ width: size, height: size }} fadeDuration={0} />
      {tint && finish === 'chrome' ? <TintLayer tint={tint} size={size} /> : null}
      <Face symbol={symbol} image={image} size={size}>
        {faceChildren}
      </Face>
      {finish === 'dark' ? (
        <Image
          source={COIN_ART}
          tintColor="#0B0607"
          fadeDuration={0}
          style={{ position: 'absolute', width: size, height: size, opacity: 0.74 }}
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
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ flex: 1 }}
      />
    </Animated.View>
  )
}

/** A sweep across the face every few seconds; it rests while a list scrolls. */
function Shine({ size, delay }: { size: number; delay: number }) {
  const d = faceDiameter(size)
  const x = useSharedValue(-1)
  const scrolling = useIsScrolling()
  useEffect(() => {
    if (scrolling) return
    x.set(
      withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(-1, { duration: 2600 }),
            withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }),
          ),
          -1,
        ),
      ),
    )
    return () => cancelAnimation(x)
  }, [x, delay, scrolling])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * d }, { rotate: '20deg' }] }))
  return <ShineBand d={d} style={style} />
}

/**
 * A chrome coin with the token's logo engraved. `spin`: a slow idle Y-axis turn (scaleX); `shine`: a sweep across
 * the face. Both are off with reduce motion, and for the dark finish.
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
  const scrolling = useIsScrolling()
  const turning = spin && motion && finish === 'chrome'
  const t = useSharedValue(0)
  useEffect(() => {
    if (!turning || scrolling) return
    // From where it rested (after a scroll), one turn every 7 s.
    const from = t.get() % 1
    t.set(withDelay(delay, withRepeat(withTiming(from + 1, { duration: 7000, easing: Easing.linear }), -1)))
    return () => cancelAnimation(t)
  }, [t, turning, delay, scrolling])
  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.max(0.06, Math.abs(Math.cos(t.value * Math.PI * 2))) }],
  }))
  return (
    <Animated.View
      accessibilityLabel={`${symbol} coin`}
      style={[{ width: size, height: size }, style, turning ? spinStyle : null]}
    >
      <CoinArt
        symbol={symbol}
        image={image ?? knownLogo(symbol)}
        size={size}
        finish={finish}
        faceChildren={shine && motion && finish === 'chrome' ? <Shine size={size} delay={delay} /> : null}
      />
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
