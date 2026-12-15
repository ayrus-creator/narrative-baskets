import { useId } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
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

/** Fading systems move slower (1.6x), Rising ones a little faster. */
export const COOLING_SLOWDOWN = 1.6
export const RISING_SPEEDUP = 1.25
export const heatTurnMs = (turnMs: number, heat?: HeatLabel) =>
  heat === 'COOLING'
    ? Math.round(turnMs * COOLING_SLOWDOWN)
    : heat === 'HOT'
      ? Math.round(turnMs / RISING_SPEEDUP)
      : turnMs

/** One breath of a star's corona. */
const CORONA_MS = 4_000
/** A planet on its own (no system clock) turns its surface once in this long. */
const SPIN_MS = 90_000

/** The theme symbol on each body: high contrast, with a soft glow of its own so it reads at a glance. */
const INK: Record<BodyKind, { color: string; opacity: number; glow: string }> = {
  star: { color: '#4A1500', opacity: 0.92, glow: '#FFF7E0' },
  ringed: { color: '#FFFFFF', opacity: 0.97, glow: '#FF8FA6' },
  cooling: { color: '#FFFFFF', opacity: 0.95, glow: '#BFE3FF' },
}

/** Body colours: lit side, mid, night side, atmosphere rim. */
const BODY: Record<BodyKind, { lit: string; mid: string; dark: string; rim: string; halo: string }> = {
  star: { lit: '#FFFFFF', mid: '#FFC062', dark: '#F0601A', rim: '#FFD27A', halo: '#FFB45C' },
  ringed: { lit: '#FF6F86', mid: '#C2122E', dark: '#4A0210', rim: '#FF6F8C', halo: '#DE2B50' },
  cooling: { lit: '#C6D6E6', mid: '#6E8297', dark: '#1E2833', rim: '#D8ECFF', halo: '#9CC0DE' },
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

/** Looping flares rising off a star's limb at a few angles. */
function flarePath(c: number, r: number): string {
  return [-0.9, 0.5, 2.2, 3.6]
    .map((a, i) => {
      const h = r * (0.22 + 0.06 * (i % 2))
      const p = (ang: number, rr: number) =>
        `${(c + Math.cos(ang) * rr).toFixed(2)} ${(c + Math.sin(ang) * rr).toFixed(2)}`
      return `M${p(a - 0.14, r * 0.98)}Q${p(a - 0.05, r + h * 1.6)} ${p(a, r + h)}Q${p(a + 0.05, r + h * 1.6)} ${p(a + 0.14, r * 0.98)}`
    })
    .join('')
}

/** A star's corona: soft rays and flares that breathe (scale and fade) on the shared clock; still with reduce motion. */
function Corona({ uid, box, r }: { uid: string; box: number; r: number }) {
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
        <Path
          d={flarePath(c, r)}
          stroke="#FFB04A"
          strokeOpacity={0.85}
          strokeWidth={Math.max(1, r * 0.06)}
          fill="none"
          strokeLinecap="round"
        />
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
  const iconBox = size * 0.44
  const draw = (stroke: string, opacity: number, width: number) =>
    icon ? (
      <G
        transform={`translate(${c - iconBox / 2} ${c - iconBox / 2}) scale(${iconBox / 24})`}
        stroke={stroke}
        strokeOpacity={opacity}
        strokeWidth={width}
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
        fontSize={size * 0.4}
        fill={stroke}
        fillOpacity={opacity}
        stroke={width > 2.5 ? stroke : undefined}
        strokeOpacity={width > 2.5 ? opacity : undefined}
        strokeWidth={width > 2.5 ? size * 0.05 : undefined}
      >
        {(name.trim()[0] ?? '?').toUpperCase()}
      </SvgText>
    )
  return (
    <G testID="planet-icon">
      {/* A soft glow under the symbol, then the symbol itself, crisp. */}
      {draw(ink.glow, 0.45, 4.6)}
      {draw(ink.color, ink.opacity, 2)}
    </G>
  )
}

/** A small seeded random, so every planet of a theme looks the same on every launch. */
function seeded(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

/**
 * One tile of a body's surface, `w` wide (the strip holds two, side by side, so it can slide round seamlessly):
 * wavy cloud bands and a storm (Steady), craters and frost (Fading), granulation and a sunspot (Rising), plus
 * a fine speckle for texture.
 */
function SurfaceTile({ kind, w, x0, seed }: { kind: BodyKind; w: number; x0: number; seed: string }) {
  const rnd = seeded(seed)
  const speck = Array.from({ length: 18 }, () => ({
    x: x0 + rnd() * w,
    y: rnd() * w,
    r: w * (0.006 + rnd() * 0.012),
    a: 0.08 + rnd() * 0.12,
  }))
  const wave = (y: number, amp: number, thick: number) => {
    let d = `M${x0} ${y}`
    for (let i = 1; i <= 8; i++)
      d += `L${(x0 + (i / 8) * w).toFixed(1)} ${(y + Math.sin((i / 8) * Math.PI * 4) * amp).toFixed(1)}`
    for (let i = 8; i >= 0; i--)
      d += `L${(x0 + (i / 8) * w).toFixed(1)} ${(y + thick + Math.sin((i / 8) * Math.PI * 4 + 1) * amp).toFixed(1)}`
    return `${d}Z`
  }
  return (
    <G>
      {kind === 'ringed' ? (
        <>
          <Path d={wave(w * 0.2, w * 0.02, w * 0.08)} fill="#FF9AAA" opacity={0.28} />
          <Path d={wave(w * 0.38, w * 0.025, w * 0.12)} fill="#5E0414" opacity={0.35} />
          <Path d={wave(w * 0.58, w * 0.02, w * 0.07)} fill="#FF8A9A" opacity={0.22} />
          <Path d={wave(w * 0.72, w * 0.02, w * 0.1)} fill="#3E020D" opacity={0.3} />
          <Ellipse cx={x0 + w * 0.62} cy={w * 0.47} rx={w * 0.09} ry={w * 0.045} fill="#FFC2CB" opacity={0.35} />
        </>
      ) : kind === 'cooling' ? (
        <>
          {[0.2, 0.55, 0.8, 0.38].map((fx, i) => (
            <G key={i}>
              <Circle
                cx={x0 + w * fx}
                cy={w * (0.25 + 0.17 * i)}
                r={w * (0.07 - i * 0.01)}
                fill="#2E3A48"
                opacity={0.45}
              />
              <Circle
                cx={x0 + w * fx - w * 0.012}
                cy={w * (0.25 + 0.17 * i) - w * 0.012}
                r={w * (0.07 - i * 0.01)}
                stroke="#DCEBF8"
                strokeOpacity={0.25}
                strokeWidth={w * 0.008}
                fill="none"
              />
            </G>
          ))}
          <Ellipse cx={x0 + w * 0.5} cy={w * 0.06} rx={w * 0.5} ry={w * 0.1} fill="#EAF4FF" opacity={0.4} />
          <Ellipse cx={x0 + w * 0.5} cy={w * 0.95} rx={w * 0.5} ry={w * 0.09} fill="#EAF4FF" opacity={0.3} />
        </>
      ) : (
        <>
          {Array.from({ length: 14 }, (_, i) => (
            <Circle
              key={i}
              cx={x0 + rnd() * w}
              cy={rnd() * w}
              r={w * (0.03 + rnd() * 0.04)}
              fill={i % 2 ? '#FFFFFF' : '#E85A12'}
              opacity={0.16}
            />
          ))}
          <Ellipse cx={x0 + w * 0.3} cy={w * 0.62} rx={w * 0.05} ry={w * 0.035} fill="#9A3204" opacity={0.45} />
        </>
      )}
      {speck.map((p, i) => (
        <Circle key={`s${i}`} cx={p.x} cy={p.y} r={p.r} fill={i % 3 ? '#000000' : '#FFFFFF'} opacity={p.a} />
      ))}
    </G>
  )
}

/** The turning surface: a strip of two tiles sliding left, clipped to the disc; one turn per `1/spin` clock turns. */
function Surface({
  kind,
  size,
  seed,
  t,
  spin,
}: {
  kind: BodyKind
  size: number
  seed: string
  t: SharedValue<number>
  spin: number
}) {
  const style = useAnimatedStyle(() => {
    const f = (t.value / (Math.PI * 2)) * spin
    return { transform: [{ translateX: -(f - Math.floor(f)) * size }] }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: size * 2, height: size }, style]}>
      <Svg width={size * 2} height={size}>
        <SurfaceTile kind={kind} w={size} x0={0} seed={seed} />
        <SurfaceTile kind={kind} w={size} x0={size} seed={seed} />
      </Svg>
    </Animated.View>
  )
}

interface PlanetProps {
  id: string
  name: string
  size: number
  heat?: HeatLabel
  /** The system's clock: the surface turns with it (`spin` turns per clock turn). Without it, its own slow clock. */
  t?: SharedValue<number>
  spin?: number
}

/**
 * A theme as a celestial body, by heat: Rising is a sun (bright core, soft corona, flares), Steady a crimson
 * banded planet with a tilted ring, Fading a grey-blue icy planet with frost. Each has a lit side and a night
 * side, a thin glowing atmosphere rim and a surface (bands, craters, granulation, a fine texture) that slowly
 * turns. The theme's symbol sits on it, bright, with a soft glow.
 */
export function Planet(p: PlanetProps) {
  return p.t ? <PlanetBody {...p} t={p.t} spin={p.spin ?? 1} /> : <PlanetOwnClock {...p} />
}

function PlanetOwnClock(p: PlanetProps) {
  const t = useOrbitClock({ turnMs: SPIN_MS })
  return <PlanetBody {...p} t={t} spin={1} />
}

function PlanetBody({ id, name, size, heat, t, spin }: PlanetProps & { t: SharedValue<number>; spin: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const kind = bodyKind(heat)
  const icon = planetIcon(id, name)
  const col = BODY[kind]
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
        {kind === 'star' ? <Corona uid={uid} box={box} r={r} /> : null}
        {/* Behind the body: the halo, and the back half of the ring. */}
        <Svg width={box} height={box} style={{ position: 'absolute' }}>
          <Defs>
            <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset={0.5} stopColor={col.halo} stopOpacity={kind === 'star' ? 0.55 : 0.32} />
              <Stop offset={0.75} stopColor={col.halo} stopOpacity={kind === 'star' ? 0.16 : 0.08} />
              <Stop offset={1} stopColor={col.halo} stopOpacity={0} />
            </RadialGradient>
            <LinearGradient id={`ring${uid}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#F2A5A0" stopOpacity={0.35} />
              <Stop offset="0.5" stopColor="#FFD2C2" stopOpacity={0.9} />
              <Stop offset="1" stopColor="#F2A5A0" stopOpacity={0.35} />
            </LinearGradient>
          </Defs>
          <Circle cx={c} cy={c} r={box / 2} fill={`url(#halo${uid})`} />
          {kind === 'ringed' ? (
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
        </Svg>
        {/* The body: base colour lit from the top-left, the turning surface, then light and shade over it. */}
        <View
          style={{
            position: 'absolute',
            left: c - r,
            top: c - r,
            width: size,
            height: size,
            borderRadius: r,
            overflow: 'hidden',
          }}
        >
          <Svg width={size} height={size} style={{ position: 'absolute' }}>
            <Defs>
              <RadialGradient id={`body${uid}`} cx="34%" cy="30%" rx="78%" ry="78%">
                <Stop offset="0" stopColor={col.lit} />
                <Stop offset="0.45" stopColor={col.mid} />
                <Stop offset="1" stopColor={col.dark} />
              </RadialGradient>
            </Defs>
            <Rect width={size} height={size} fill={`url(#body${uid})`} />
          </Svg>
          <Surface kind={kind} size={size} seed={id} t={t} spin={spin} />
          <Svg width={size} height={size} style={{ position: 'absolute' }}>
            <Defs>
              {/* Night side: shade growing towards the bottom-right. */}
              <RadialGradient id={`night${uid}`} cx="28%" cy="24%" rx="95%" ry="95%">
                <Stop offset="0.45" stopColor="#000000" stopOpacity={0} />
                <Stop offset="0.8" stopColor="#000000" stopOpacity={kind === 'star' ? 0.12 : 0.5} />
                <Stop offset="1" stopColor="#000000" stopOpacity={kind === 'star' ? 0.22 : 0.78} />
              </RadialGradient>
              {/* Limb: the edge of a sphere is darker (a sun's is redder). */}
              <RadialGradient id={`limb${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0.72" stopColor={kind === 'star' ? '#E0400A' : '#000000'} stopOpacity={0} />
                <Stop
                  offset="1"
                  stopColor={kind === 'star' ? '#E0400A' : '#000000'}
                  stopOpacity={kind === 'star' ? 0.45 : 0.35}
                />
              </RadialGradient>
              <RadialGradient id={`lit${uid}`} cx="30%" cy="26%" rx="38%" ry="38%">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={kind === 'star' ? 0.55 : 0.3} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={size} height={size} fill={`url(#limb${uid})`} />
            <Rect width={size} height={size} fill={`url(#night${uid})`} />
            <Rect width={size} height={size} fill={`url(#lit${uid})`} />
          </Svg>
        </View>
        {/* Over the body: the atmosphere rim (brighter on the lit side), frost, the symbol, the front of the ring. */}
        <Svg width={box} height={box} style={{ position: 'absolute' }}>
          <Defs>
            <LinearGradient id={`rim${uid}`} x1="0.15" y1="0.1" x2="0.85" y2="0.9">
              <Stop offset="0" stopColor={col.rim} stopOpacity={0.95} />
              <Stop offset="0.55" stopColor={col.rim} stopOpacity={0.35} />
              <Stop offset="1" stopColor={col.rim} stopOpacity={0.08} />
            </LinearGradient>
          </Defs>
          <Circle
            cx={c}
            cy={c}
            r={r + size * 0.025}
            stroke={col.rim}
            strokeOpacity={0.18}
            strokeWidth={size * 0.06}
            fill="none"
          />
          <Circle
            cx={c}
            cy={c}
            r={r - size * 0.004}
            stroke={`url(#rim${uid})`}
            strokeWidth={size * 0.022}
            fill="none"
          />
          {kind === 'cooling' ? (
            <Path
              d={`M${c - r * 0.92} ${c - r * 0.3}A${r} ${r} 0 0 1 ${c + r * 0.3} ${c - r * 0.95}`}
              stroke="#F2F8FF"
              strokeOpacity={0.7}
              strokeWidth={size * 0.03}
              strokeLinecap="round"
              strokeDasharray={`${size * 0.04},${size * 0.025}`}
              fill="none"
            />
          ) : null}
          <Icon icon={icon} name={name} c={c} size={size} kind={kind} />
          {kind === 'ringed' ? (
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
