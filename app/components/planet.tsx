import { useEffect, useId, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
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
import {
  BANDS,
  COLD_SLOWDOWN,
  MORPH_MS,
  bodyLayers,
  bodyScale,
  coronaOf,
  flaresOf,
  giantMix,
  glowOf,
  lensOf,
  orbitSpeedOf,
  planetMix,
  sunMix,
  temperatureOf,
} from '@/lib/heat-body'
import { useMotion } from '@/lib/motion'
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
/** What a body is at a temperature: a star (warm to giant) or a cold planet (under 30). */
export type BodyKind = 'star' | 'planet'
export const bodyKind = (temperature: number): BodyKind => (temperature < BANDS.warm ? 'planet' : 'star')

/** Kept for callers: Fading's slowdown is now the cold end of the speed curve. */
export const COOLING_SLOWDOWN = COLD_SLOWDOWN

/** One orbit at this temperature (label-only themes: the middle of their band): faster when hotter. */
export const heatTurnMs = (turnMs: number, heat?: HeatLabel, temperature?: number | null) =>
  Math.round(turnMs / orbitSpeedOf(temperatureOf(temperature, heat)))

/** One breath of a star's corona. */
const CORONA_MS = 4_000
/** A body on its own (no system clock) turns its surface once in this long. */
const SPIN_MS = 90_000

/** Star palettes, cool to hot: ember (cooling star), sun, giant. Each is lit / mid / limb. */
const EMBER = { lit: '#FFC4A0', mid: '#E2562C', dark: '#6E1408' }
const SUN = { lit: '#FFFFFA', mid: '#FFE08C', dark: '#FF9C34' }
const GIANT = { lit: '#FFFFFF', mid: '#FFFCEE', dark: '#FFDE96' }
const PLANET = { lit: '#B7C7D8', mid: '#62768C', dark: '#18212B' }

/** Tapered rays around a star, as one path (centred on c). */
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
  return [-0.9, 0.5, 2.2, 3.6, 4.9]
    .map((a, i) => {
      const h = r * (0.24 + 0.08 * (i % 2))
      const p = (ang: number, rr: number) =>
        `${(c + Math.cos(ang) * rr).toFixed(2)} ${(c + Math.sin(ang) * rr).toFixed(2)}`
      return `M${p(a - 0.14, r * 0.98)}Q${p(a - 0.05, r + h * 1.6)} ${p(a, r + h)}Q${p(a + 0.05, r + h * 1.6)} ${p(a + 0.14, r * 0.98)}`
    })
    .join('')
}

const fill = StyleSheet.absoluteFill

/** A layer whose opacity follows the temperature (UI thread). */
function Fade({
  temp,
  of,
  children,
  style,
}: {
  temp: SharedValue<number>
  of: (t: number) => number
  children: ReactNode
  style?: object
}) {
  const a = useAnimatedStyle(() => ({ opacity: of(temp.value) }))
  return (
    <Animated.View pointerEvents="none" style={[fill, style, a]}>
      {children}
    </Animated.View>
  )
}

/**
 * A star's corona: rays (strength by temperature) and flares (only when hot), breathing on their own clock. Still
 * with reduce motion.
 */
function Corona({ uid, box, r, temp }: { uid: string; box: number; r: number; temp: SharedValue<number> }) {
  const t = useOrbitClock({ turnMs: CORONA_MS })
  const rays = useAnimatedStyle(() => {
    const k = Math.sin(t.value)
    const big = coronaOf(temp.value)
    return {
      opacity: big * (0.75 + 0.25 * k),
      transform: [{ scale: 0.82 + 0.3 * big + 0.05 * k }, { rotate: `${(Math.cos(t.value) * 5).toFixed(2)}deg` }],
    }
  })
  const flares = useAnimatedStyle(() => ({
    opacity: flaresOf(temp.value) * (0.7 + 0.3 * Math.sin(t.value * 2)),
    transform: [{ scale: 1 + 0.04 * Math.sin(t.value * 2) }],
  }))
  const c = box / 2
  return (
    <>
      <Animated.View pointerEvents="none" style={[fill, rays]}>
        <Svg width={box} height={box}>
          <Defs>
            <RadialGradient id={`ray${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0.3" stopColor="#FFFBEA" stopOpacity={1} />
              <Stop offset="0.65" stopColor="#FFDE96" stopOpacity={0.6} />
              <Stop offset="1" stopColor="#FFD27A" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Path d={rayPath(c, box * 0.3, box * 0.5, 16)} fill={`url(#ray${uid})`} />
        </Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[fill, flares]}>
        <Svg width={box} height={box}>
          <Path
            d={flarePath(c, r)}
            stroke="#FFE296"
            strokeOpacity={0.95}
            strokeWidth={Math.max(1, r * 0.07)}
            fill="none"
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>
    </>
  )
}

/** The theme symbol: crisp, with a soft glow under it. Dark ink on a star, white on a planet. */
function Icon({
  icon,
  name,
  c,
  size,
  ink,
}: {
  icon: PlanetIcon | null
  name: string
  c: number
  size: number
  ink: { color: string; opacity: number; glow: string }
}) {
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
      {draw(ink.glow, 0.45, 4.6)}
      {draw(ink.color, ink.opacity, 2)}
    </G>
  )
}
const STAR_INK = { color: '#4A1500', opacity: 0.92, glow: '#FFF7E0' }
const PLANET_INK = { color: '#FFFFFF', opacity: 0.96, glow: '#BFE3FF' }

/** A small seeded random, so every body of a theme looks the same on every launch. */
function seeded(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

/** One tile of a surface, `w` wide (a strip holds two so it slides round seamlessly), plus a fine speckle. */
function SurfaceTile({ kind, w, x0, seed }: { kind: BodyKind; w: number; x0: number; seed: string }) {
  const rnd = seeded(seed)
  const speck = Array.from({ length: 18 }, () => ({
    x: x0 + rnd() * w,
    y: rnd() * w,
    r: w * (0.006 + rnd() * 0.012),
    a: 0.08 + rnd() * 0.12,
  }))
  return (
    <G>
      {kind === 'planet' ? (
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
          <Ellipse cx={x0 + w * 0.3} cy={w * 0.62} rx={w * 0.05} ry={w * 0.035} fill="#9A3204" opacity={0.4} />
        </>
      )}
      {speck.map((p, i) => (
        <Circle key={`s${i}`} cx={p.x} cy={p.y} r={p.r} fill={i % 3 ? '#000000' : '#FFFFFF'} opacity={p.a} />
      ))}
    </G>
  )
}

/** The turning surface: two tiles sliding left inside the disc; `spin` turns per clock turn. */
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

/** A sphere's base: a radial gradient lit from the top-left. */
function Ball({ uid, size, col }: { uid: string; size: number; col: { lit: string; mid: string; dark: string } }) {
  return (
    <Svg width={size} height={size} style={fill}>
      <Defs>
        <RadialGradient id={`b${uid}`} cx="34%" cy="30%" rx="78%" ry="78%">
          <Stop offset="0" stopColor={col.lit} />
          <Stop offset="0.45" stopColor={col.mid} />
          <Stop offset="1" stopColor={col.dark} />
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#b${uid})`} />
    </Svg>
  )
}

interface PlanetProps {
  id: string
  name: string
  /** The largest the body gets (a giant); cooler bodies are drawn smaller inside it. */
  size: number
  heat?: HeatLabel
  /** The theme's heat, 0-100 (from the server; label-only themes fall back to the middle of their band). */
  temperature?: number | null
  /** Morph once from this temperature (the last visit's) to `temperature`. */
  morphFrom?: number | null
  /** The system's clock: the surface turns with it (`spin` turns per clock turn). Without it, its own slow clock. */
  t?: SharedValue<number>
  spin?: number
  /** Surface texture and its turning; off for list cards on low-end phones (fewer layers). */
  detail?: boolean
}

/**
 * A theme as a body on one heat scale (see lib/heat-body): from a small, dim, icy planet through a cooling star
 * and a glowing sun to a giant star with a big corona, flares and a lens glow. Size, colour, glow and corona all
 * follow the temperature continuously (a shared value, so a morph runs on the UI thread). The surface turns
 * slowly; the theme's symbol sits on it, bright, with a soft glow.
 */
export function Planet(p: PlanetProps) {
  return p.t ? <PlanetBody {...p} t={p.t} spin={p.spin ?? 1} /> : <PlanetOwnClock {...p} />
}

function PlanetOwnClock(p: PlanetProps) {
  const t = useOrbitClock({ turnMs: SPIN_MS })
  return <PlanetBody {...p} t={t} spin={1} />
}

function PlanetBody({
  id,
  name,
  size,
  heat,
  temperature,
  morphFrom,
  detail = true,
  t,
  spin,
}: PlanetProps & { t: SharedValue<number>; spin: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const motion = useMotion()
  const target = temperatureOf(temperature, heat)
  const from = morphFrom != null && motion ? morphFrom : target
  const temp = useSharedValue(from)
  useEffect(() => {
    if (!motion) return temp.set(target)
    // A morph (the theme screen, heat changed since the last visit) starts from the old temperature; otherwise a
    // changed score glides from wherever the body is.
    if (morphFrom != null) temp.set(morphFrom)
    if (temp.get() !== target) temp.set(withTiming(target, { duration: MORPH_MS, easing: Easing.inOut(Easing.cubic) }))
  }, [motion, morphFrom, target, temp])

  const layers = bodyLayers(from, target)
  const icon = planetIcon(id, name)
  const box = size * 1.6
  const c = box / 2
  const r = size / 2
  const off = -(box - size) / 2
  const kind = bodyKind(target)

  const scaled = useAnimatedStyle(() => ({ transform: [{ scale: bodyScale(temp.value) }] }))
  const starOnly = (v: number) => {
    'worklet'
    return 1 - planetMix(v)
  }

  return (
    <View
      style={{ width: size, height: size }}
      accessibilityLabel={`${name} ${kind === 'star' ? 'star' : 'planet'}`}
      testID="planet"
    >
      <Animated.View style={[{ position: 'absolute', left: off, top: off, width: box, height: box }, scaled]}>
        {/* Halo: warm light around a star (none on a cold planet). */}
        {layers.star ? (
          <Fade temp={temp} of={glowOf}>
            <Svg width={box} height={box}>
              <Defs>
                <RadialGradient id={`halo${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                  <Stop offset={0.4} stopColor="#FFEFC4" stopOpacity={0.8} />
                  <Stop offset={0.65} stopColor="#FFD890" stopOpacity={0.22} />
                  <Stop offset={1} stopColor="#FFD890" stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Circle cx={c} cy={c} r={box / 2} fill={`url(#halo${uid})`} />
            </Svg>
          </Fade>
        ) : null}
        {layers.corona ? <Corona uid={uid} box={box} r={r} temp={temp} /> : null}

        {/* The disc: star palettes (ember, sun, giant) and the cold planet, cross-faded by temperature. */}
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
          {layers.star ? (
            <>
              <Ball uid={`e${uid}`} size={size} col={EMBER} />
              <Fade temp={temp} of={sunMix}>
                <Ball uid={`s${uid}`} size={size} col={SUN} />
              </Fade>
              <Fade temp={temp} of={giantMix}>
                <Ball uid={`g${uid}`} size={size} col={GIANT} />
              </Fade>
              {detail ? <Surface kind="star" size={size} seed={id} t={t} spin={spin} /> : null}
            </>
          ) : null}
          {layers.planet ? (
            <Fade temp={temp} of={planetMix}>
              <Ball uid={`p${uid}`} size={size} col={PLANET} />
              {detail ? <Surface kind="planet" size={size} seed={id} t={t} spin={spin} /> : null}
            </Fade>
          ) : null}
          <Svg width={size} height={size} style={fill}>
            <Defs>
              <RadialGradient id={`limb${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0.72" stopColor="#000000" stopOpacity={0} />
                <Stop offset="1" stopColor="#000000" stopOpacity={0.3} />
              </RadialGradient>
              <RadialGradient id={`lit${uid}`} cx="30%" cy="26%" rx="38%" ry="38%">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.3} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={size} height={size} fill={`url(#limb${uid})`} />
            <Rect width={size} height={size} fill={`url(#lit${uid})`} />
          </Svg>
          {/* A planet's night side (a star lights itself). */}
          {layers.planet ? (
            <Fade temp={temp} of={planetMix}>
              <Svg width={size} height={size}>
                <Defs>
                  <RadialGradient id={`night${uid}`} cx="28%" cy="24%" rx="95%" ry="95%">
                    <Stop offset="0.45" stopColor="#000000" stopOpacity={0} />
                    <Stop offset="0.8" stopColor="#000000" stopOpacity={0.5} />
                    <Stop offset="1" stopColor="#000000" stopOpacity={0.8} />
                  </RadialGradient>
                </Defs>
                <Rect width={size} height={size} fill={`url(#night${uid})`} />
              </Svg>
            </Fade>
          ) : null}
        </View>

        {/* Rims and the symbol: a warm limb glow on a star, a faint frost rim on a planet. */}
        {layers.star ? (
          <Fade temp={temp} of={starOnly}>
            <Svg width={box} height={box}>
              <Circle
                cx={c}
                cy={c}
                r={r + size * 0.02}
                stroke="#FFD27A"
                strokeOpacity={0.3}
                strokeWidth={size * 0.05}
                fill="none"
              />
              <Icon icon={icon} name={name} c={c} size={size} ink={STAR_INK} />
            </Svg>
          </Fade>
        ) : null}
        {layers.planet ? (
          <Fade temp={temp} of={planetMix}>
            <Svg width={box} height={box}>
              <Circle
                cx={c}
                cy={c}
                r={r - size * 0.006}
                stroke="#D8ECFF"
                strokeOpacity={0.45}
                strokeWidth={size * 0.018}
                fill="none"
              />
              <Path
                d={`M${c - r * 0.92} ${c - r * 0.3}A${r} ${r} 0 0 1 ${c + r * 0.3} ${c - r * 0.95}`}
                stroke="#F2F8FF"
                strokeOpacity={0.55}
                strokeWidth={size * 0.025}
                strokeLinecap="round"
                strokeDasharray={`${size * 0.04},${size * 0.025}`}
                fill="none"
              />
              <Icon icon={icon} name={name} c={c} size={size} ink={PLANET_INK} />
            </Svg>
          </Fade>
        ) : null}

        {/* A giant's lens glow: a soft horizontal streak through the core. */}
        {layers.lens ? (
          <Fade temp={temp} of={lensOf}>
            <Svg width={box} height={box}>
              <Defs>
                <RadialGradient id={`lens${uid}`} cx="50%" cy="50%" rx="50%" ry="50%">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
                  <Stop offset="0.4" stopColor="#FFF4DC" stopOpacity={0.5} />
                  <Stop offset="1" stopColor="#FFB060" stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Ellipse cx={c} cy={c} rx={box / 2} ry={size * 0.06} fill={`url(#lens${uid})`} />
            </Svg>
          </Fade>
        ) : null}
      </Animated.View>
    </View>
  )
}

/**
 * The theme's symbol alone (static SVG, never animated), laid over a Skia body: dark ink on a star, white on a
 * cold planet, with a soft glow under it.
 */
export function PlanetSymbol({ id, name, size, cold }: { id: string; name: string; size: number; cold: boolean }) {
  const box = size * 1.6
  return (
    <Svg width={box} height={box} pointerEvents="none">
      <Icon icon={planetIcon(id, name)} name={name} c={box / 2} size={size} ink={cold ? PLANET_INK : STAR_INK} />
    </Svg>
  )
}
