import { useId } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg'
import { fonts } from '@/components/theme'
import type { HeatLabel } from '@/lib/api'
import { useOrbitClock } from '@/lib/orbit'

export type PlanetIcon =
  'chip' | 'frog' | 'dog' | 'cat' | 'gamepad' | 'columns' | 'antenna' | 'building' | 'dollar' | 'rocket'

/** The icon for a theme, from its CoinGecko category id and name; null = use its first letter. */
export function planetIcon(id: string, name: string): PlanetIcon | null {
  const s = `${id} ${name}`.toLowerCase()
  if (/\b(ai|artificial|agents?)\b|artificial-intelligence|ai-/.test(s)) return 'chip'
  if (/dog|shib|inu\b/.test(s)) return 'dog'
  if (/\bcats?\b|cat-/.test(s)) return 'cat'
  if (/frog|pepe|meme/.test(s)) return 'frog'
  if (/gam(e|ing)|metaverse/.test(s)) return 'gamepad'
  if (/depin|infrastructure|wireless|\biot\b/.test(s)) return 'antenna'
  if (/rwa|real[- ]world|tokeni[sz]ed/.test(s)) return 'building'
  if (/stable/.test(s)) return 'dollar'
  if (/launch|pump/.test(s)) return 'rocket'
  if (/defi|\bdex\b|lending|finance|yield|liquid/.test(s)) return 'columns'
  return null
}

/** Line icons on a 24-unit grid. */
function IconPaths({ icon }: { icon: PlanetIcon }) {
  switch (icon) {
    case 'chip':
      return (
        <>
          <Rect x={6.5} y={6.5} width={11} height={11} rx={2} />
          <Rect x={10} y={10} width={4} height={4} rx={0.6} />
          <Path d="M9 3v3.5M12 3v3.5M15 3v3.5M9 17.5V21M12 17.5V21M15 17.5V21M3 9h3.5M3 12h3.5M3 15h3.5M17.5 9H21M17.5 12H21M17.5 15H21" />
        </>
      )
    case 'frog':
      return (
        <>
          <Path d="M3.5 15c0-3.6 3.8-6.2 8.5-6.2s8.5 2.6 8.5 6.2-3.8 5-8.5 5-8.5-1.4-8.5-5z" />
          <Circle cx={7.8} cy={8.2} r={2.6} />
          <Circle cx={16.2} cy={8.2} r={2.6} />
          <Circle cx={7.8} cy={8.2} r={0.7} />
          <Circle cx={16.2} cy={8.2} r={0.7} />
          <Path d="M8 15.2q4 2.4 8 0" />
        </>
      )
    case 'dog':
      return (
        <>
          <Path d="M7 9.5C7 6.5 9.2 4 12 4s5 2.5 5 5.5V13c0 3.4-2.2 6.5-5 6.5S7 16.4 7 13z" />
          <Path d="M7 8.5 4 5.5l-.6 6.2L7 12M17 8.5l3-3 .6 6.2L17 12" />
          <Path d="M10 10.5v.01M14 10.5v.01M10.8 14.4h2.4L12 15.8z" />
        </>
      )
    case 'cat':
      return (
        <>
          <Path d="M5 19.5V7.5l3.6 3h6.8l3.6-3v12z" />
          <Path d="M9.5 13.5v.01M14.5 13.5v.01M11.2 16h1.6L12 16.9zM3 15.5h4M3 18h4M17 15.5h4M17 18h4" />
        </>
      )
    case 'gamepad':
      return (
        <>
          <Path d="M7.2 8.5h9.6a4.2 4.2 0 0 1 4.2 4.2v1.6a2.6 2.6 0 0 1-4.6 1.7L14.8 14H9.2l-1.6 2a2.6 2.6 0 0 1-4.6-1.7v-1.6a4.2 4.2 0 0 1 4.2-4.2z" />
          <Path d="M7.5 10.8v3.4M5.8 12.5h3.4M15.5 11.5v.01M17.5 13.2v.01" />
        </>
      )
    case 'columns':
      return <Path d="M3 9.2 12 4l9 5.2M5 9.5v8M9.7 9.5v8M14.3 9.5v8M19 9.5v8M3 20h18" />
    case 'antenna':
      return (
        <>
          <Circle cx={12} cy={9.5} r={1.7} />
          <Path d="M8.6 6.1a4.8 4.8 0 0 0 0 6.8M15.4 6.1a4.8 4.8 0 0 1 0 6.8M5.9 3.4a8.6 8.6 0 0 0 0 12.2M18.1 3.4a8.6 8.6 0 0 1 0 12.2M12 11.2V21M9 21h6" />
        </>
      )
    case 'building':
      return (
        <Path d="M5 21V5.2L12 3v18M12 8.5h7V21M3 21h18M8.3 8.5v.01M8.3 12v.01M8.3 15.5v.01M15.5 12v.01M15.5 15.5v.01" />
      )
    case 'dollar':
      return (
        <Path d="M12 3v18M16.6 7.4C15.8 5.9 14.1 5 12 5c-2.6 0-4.6 1.3-4.6 3.3 0 4.8 9.2 2.4 9.2 7.2 0 2-2 3.5-4.6 3.5-2.3 0-4.1-1-4.9-2.7" />
      )
    case 'rocket':
      return (
        <>
          <Path d="M12 2.8c3.1 2.1 5 5.6 5 9.6L15 16H9l-2-3.6c0-4 1.9-7.5 5-9.6z" />
          <Circle cx={12} cy={10} r={1.7} />
          <Path d="M9 16l-2.2 4.2 3.2-1.6M15 16l2.2 4.2-3.2-1.6M12 18v3" />
        </>
      )
  }
}

/** What a theme looks like by heat: Rising burns as a star, Steady is a ringed crimson planet, Fading cools. */
export type BodyKind = 'star' | 'ringed' | 'cooling'
export const bodyKind = (heat: HeatLabel = 'WARM'): BodyKind =>
  heat === 'HOT' ? 'star' : heat === 'COOLING' ? 'cooling' : 'ringed'

/** Fading systems move slower: their orbits take this much longer. */
export const COOLING_SLOWDOWN = 1.6
export const heatTurnMs = (turnMs: number, heat?: HeatLabel) =>
  heat === 'COOLING' ? Math.round(turnMs * COOLING_SLOWDOWN) : turnMs

/** One breath of a star's corona. */
const CORONA_MS = 4_000

/** Ink for the theme icon on each body: kept soft so it sits on the surface rather than on top of it. */
const INK: Record<BodyKind, { color: string; opacity: number }> = {
  star: { color: '#8A2E06', opacity: 0.55 },
  ringed: { color: '#FFF1F2', opacity: 0.82 },
  cooling: { color: '#EAF1F8', opacity: 0.7 },
}

/** Tapered rays around a star, as one path (on a box of `box`, centred). */
function rayPath(c: number, inner: number, outer: number, count: number): string {
  let d = ''
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const long = i % 2 ? 0.78 : 1
    const w = (Math.PI / count) * 0.42
    const tip = inner + (outer - inner) * long
    const p = (ang: number, r: number) => `${(c + Math.cos(ang) * r).toFixed(2)} ${(c + Math.sin(ang) * r).toFixed(2)}`
    d += `M${p(a - w, inner)}L${p(a, tip)}L${p(a + w, inner)}Z`
  }
  return d
}

/** A star's corona: soft rays that breathe (scale and fade) on the shared orbit clock; still with reduce motion. */
function Corona({ uid, box }: { uid: string; box: number }) {
  const t = useOrbitClock({ turnMs: CORONA_MS })
  const style = useAnimatedStyle(() => {
    const k = Math.sin(t.value)
    // A gentle sway, not a spin: the clock restarts each loop, and only periodic functions of it stay seamless.
    return {
      opacity: 0.72 + 0.28 * k,
      transform: [{ scale: 1 + 0.06 * k }, { rotate: `${(Math.cos(t.value) * 5).toFixed(2)}deg` }],
    }
  })
  const c = box / 2
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: box, height: box }, style]}>
      <Svg width={box} height={box}>
        <Defs>
          <RadialGradient id={`ray${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0.3" stopColor="#FFC56B" stopOpacity={0.75} />
            <Stop offset="1" stopColor="#FF7A2E" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Path d={rayPath(c, box * 0.3, box * 0.5, 16)} fill={`url(#ray${uid})`} />
      </Svg>
    </Animated.View>
  )
}

function Icon({
  icon,
  name,
  c,
  size,
  kind,
}: {
  icon: PlanetIcon | null
  name: string
  c: number
  size: number
  kind: BodyKind
}) {
  const ink = INK[kind]
  const iconBox = size * 0.42
  return icon ? (
    <G
      transform={`translate(${c - iconBox / 2} ${c - iconBox / 2}) scale(${iconBox / 24})`}
      stroke={ink.color}
      strokeOpacity={ink.opacity}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <IconPaths icon={icon} />
    </G>
  ) : (
    <SvgText
      x={c}
      y={c + size * 0.14}
      textAnchor="middle"
      fontFamily={fonts.display}
      fontSize={size * 0.38}
      fill={ink.color}
      fillOpacity={ink.opacity}
    >
      {(name.trim()[0] ?? '?').toUpperCase()}
    </SvgText>
  )
}

/**
 * A theme as a celestial body, by heat, in a flat illustrated style (soft gradients, a crescent of shade, no 3D
 * glints, no blur): Rising is a star (white-orange core, a breathing corona), Steady a crimson planet with a
 * tilted ring, Fading a dim grey-blue planet with a frosty halo. The theme's icon sits softly on the body.
 * Static SVG except the star's corona.
 */
export function Planet({ id, name, size, heat }: { id: string; name: string; size: number; heat?: HeatLabel }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const kind = bodyKind(heat)
  const icon = planetIcon(id, name)
  const box = size * 1.6
  const c = box / 2
  const r = size / 2
  const off = -(box - size) / 2
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityLabel={`${name} ${kind === 'star' ? 'star' : 'planet'}`}
      testID="planet"
    >
      <View style={{ position: 'absolute', left: off, top: off, width: box, height: box }}>
        {kind === 'star' ? <Corona uid={uid} box={box} /> : null}
        <Svg width={box} height={box}>
          <Defs>
            <ClipPath id={`clip${uid}`}>
              <Circle cx={c} cy={c} r={r} />
            </ClipPath>
            {kind === 'star' ? (
              <>
                <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                  <Stop offset="0.5" stopColor="#FFB45C" stopOpacity={0.55} />
                  <Stop offset="0.75" stopColor="#F2622A" stopOpacity={0.16} />
                  <Stop offset="1" stopColor="#B8300E" stopOpacity={0} />
                </RadialGradient>
                <RadialGradient id={`body${uid}`} cx="45%" cy="42%" rx="60%" ry="60%">
                  <Stop offset="0" stopColor="#FFFFFF" />
                  <Stop offset="0.3" stopColor="#FFF0C8" />
                  <Stop offset="0.65" stopColor="#FFB04A" />
                  <Stop offset="1" stopColor="#F26A1E" />
                </RadialGradient>
              </>
            ) : kind === 'ringed' ? (
              <>
                <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                  <Stop offset="0.55" stopColor="#DE2B50" stopOpacity={0.32} />
                  <Stop offset="1" stopColor="#5F0213" stopOpacity={0} />
                </RadialGradient>
                <LinearGradient id={`body${uid}`} x1="0.2" y1="0.05" x2="0.8" y2="1">
                  <Stop offset="0" stopColor="#F04A63" />
                  <Stop offset="0.55" stopColor="#C2122E" />
                  <Stop offset="1" stopColor="#7A0418" />
                </LinearGradient>
                <LinearGradient id={`ring${uid}`} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#F2A5A0" stopOpacity={0.35} />
                  <Stop offset="0.5" stopColor="#FFD2C2" stopOpacity={0.9} />
                  <Stop offset="1" stopColor="#F2A5A0" stopOpacity={0.35} />
                </LinearGradient>
              </>
            ) : (
              <>
                <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                  <Stop offset="0.55" stopColor="#CFE3F5" stopOpacity={0.22} />
                  <Stop offset="0.8" stopColor="#8FB0CC" stopOpacity={0.08} />
                  <Stop offset="1" stopColor="#8FB0CC" stopOpacity={0} />
                </RadialGradient>
                <LinearGradient id={`body${uid}`} x1="0.2" y1="0.05" x2="0.8" y2="1">
                  <Stop offset="0" stopColor="#8EA2B6" />
                  <Stop offset="0.6" stopColor="#5C6E82" />
                  <Stop offset="1" stopColor="#323E4D" />
                </LinearGradient>
              </>
            )}
          </Defs>
          <Circle cx={c} cy={c} r={box / 2} fill={`url(#halo${uid})`} />
          {kind === 'ringed' ? (
            // The back half of the ring, behind the planet.
            <G transform={`translate(${c} ${c}) rotate(-18)`}>
              <Ellipse
                rx={r * 1.55}
                ry={r * 0.4}
                stroke={`url(#ring${uid})`}
                strokeOpacity={0.6}
                strokeWidth={size * 0.055}
                fill="none"
              />
            </G>
          ) : null}
          <Circle cx={c} cy={c} r={r} fill={`url(#body${uid})`} />
          <G clipPath={`url(#clip${uid})`}>
            {kind === 'ringed' ? (
              <>
                {/* Soft cloud bands. */}
                <Ellipse cx={c} cy={c - r * 0.35} rx={r * 1.2} ry={r * 0.1} fill="#FF8A9A" opacity={0.22} />
                <Ellipse cx={c} cy={c + r * 0.1} rx={r * 1.2} ry={r * 0.14} fill="#5E0414" opacity={0.25} />
                <Ellipse cx={c} cy={c + r * 0.5} rx={r * 1.2} ry={r * 0.08} fill="#FF8A9A" opacity={0.16} />
              </>
            ) : kind === 'cooling' ? (
              <>
                {/* Old craters. */}
                <Circle cx={c - r * 0.38} cy={c + r * 0.3} r={r * 0.16} fill="#3A4757" opacity={0.45} />
                <Circle cx={c + r * 0.42} cy={c - r * 0.3} r={r * 0.11} fill="#3A4757" opacity={0.4} />
                <Circle cx={c + r * 0.15} cy={c + r * 0.55} r={r * 0.08} fill="#3A4757" opacity={0.35} />
              </>
            ) : null}
            {/* The crescent of shade: flat, the way illustrations draw it. */}
            {kind === 'star' ? null : (
              <Circle
                cx={c + r * 0.5}
                cy={c + r * 0.42}
                r={r * 1.05}
                fill={kind === 'cooling' ? '#0B1220' : '#2A0008'}
                opacity={kind === 'cooling' ? 0.45 : 0.38}
              />
            )}
            {/* A soft lit cap, top-left. */}
            <Circle
              cx={c - r * 0.55}
              cy={c - r * 0.55}
              r={r * 0.75}
              fill="#FFFFFF"
              opacity={kind === 'star' ? 0.25 : kind === 'cooling' ? 0.08 : 0.1}
            />
          </G>
          {kind === 'cooling' ? (
            // A thin rim of frost.
            <Circle cx={c} cy={c} r={r} stroke="#DCEBF8" strokeOpacity={0.35} strokeWidth={size * 0.02} fill="none" />
          ) : null}
          <Icon icon={icon} name={name} c={c} size={size} kind={kind} />
          {kind === 'ringed' ? (
            // The front half of the ring, over the planet.
            <G transform={`translate(${c} ${c}) rotate(-18)`}>
              <Path
                d={`M${-r * 1.55} 0A${r * 1.55} ${r * 0.4} 0 0 0 ${r * 1.55} 0`}
                stroke={`url(#ring${uid})`}
                strokeWidth={size * 0.055}
                strokeLinecap="round"
                fill="none"
              />
            </G>
          ) : null}
        </Svg>
      </View>
    </View>
  )
}
