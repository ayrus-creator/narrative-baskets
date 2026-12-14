import { useId } from 'react'
import { View } from 'react-native'
import Svg, {
  Circle,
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

/**
 * A theme as a planet: a glowing crimson sphere (lit from the top-left, warm rim light on the far edge, a soft
 * halo) with the theme's icon inside, or its first letter. Static SVG, no blur.
 */
export function Planet({ id, name, size }: { id: string; name: string; size: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const icon = planetIcon(id, name)
  const box = size * 1.6
  const c = box / 2
  const r = size / 2
  const iconBox = size * 0.46
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${name} planet`} testID="planet">
      <Svg width={box} height={box} style={{ position: 'absolute', left: -(box - size) / 2, top: -(box - size) / 2 }}>
        <Defs>
          <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0.55" stopColor="#DE2B50" stopOpacity={0.5} />
            <Stop offset="0.75" stopColor="#A00116" stopOpacity={0.18} />
            <Stop offset="1" stopColor="#5F0213" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`body${uid}`} cx="36%" cy="30%" rx="72%" ry="72%" fx="34%" fy="28%">
            <Stop offset="0" stopColor="#FF9AA8" />
            <Stop offset="0.22" stopColor="#E8344F" />
            <Stop offset="0.58" stopColor="#B0011A" />
            <Stop offset="1" stopColor="#2A0008" />
          </RadialGradient>
          <RadialGradient id={`shade${uid}`} cx="70%" cy="74%" rx="60%" ry="60%">
            <Stop offset="0" stopColor="#000" stopOpacity={0.45} />
            <Stop offset="1" stopColor="#000" stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={`rim${uid}`} x1="0.15" y1="0.1" x2="0.9" y2="0.95">
            <Stop offset="0.45" stopColor="#EF9958" stopOpacity={0} />
            <Stop offset="1" stopColor="#EF9958" stopOpacity={0.95} />
          </LinearGradient>
        </Defs>
        <Circle cx={c} cy={c} r={box / 2} fill={`url(#halo${uid})`} />
        <Circle cx={c} cy={c} r={r} fill={`url(#body${uid})`} />
        <Circle cx={c} cy={c} r={r} fill={`url(#shade${uid})`} />
        {/* Specular glint. */}
        <Ellipse cx={c - r * 0.36} cy={c - r * 0.44} rx={r * 0.24} ry={r * 0.13} fill="#FFFFFF" opacity={0.32} />
        <Circle cx={c} cy={c} r={r - size * 0.012} stroke={`url(#rim${uid})`} strokeWidth={size * 0.028} fill="none" />
        {icon ? (
          <G
            transform={`translate(${c - iconBox / 2} ${c - iconBox / 2}) scale(${iconBox / 24})`}
            stroke="#FFF4F5"
            strokeOpacity={0.94}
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
            y={c + size * 0.15}
            textAnchor="middle"
            fontFamily={fonts.display}
            fontSize={size * 0.42}
            fill="#FFF4F5"
            fillOpacity={0.94}
          >
            {(name.trim()[0] ?? '?').toUpperCase()}
          </SvgText>
        )}
      </Svg>
    </View>
  )
}
