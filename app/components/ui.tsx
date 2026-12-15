import { BlurView } from 'expo-blur'
import * as Haptics from 'expo-haptics'
import { LinearGradient } from 'expo-linear-gradient'
import { PropsWithChildren, ReactNode, useId, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useSettings } from '@/components/settings-provider'
import { crimsonGradient, fonts, glassGradient, palette, TAP } from '@/components/theme'
import type { Heat, HeatLabel, RiskLevel } from '@/lib/api'
import { riskLabel, signedPct, signedUsd, TREND_EXPLAINER, trendWord, vsSolana } from '@/lib/format'
import { useMotion } from '@/lib/motion'

/**
 * Colour roles used across the app, mapped onto the Crimson Chrome palette (components/theme.ts).
 * `success` / `danger` stay semantic; profit and loss use `gain` / `loss` only.
 */
export const colors = {
  text: palette.text,
  muted: palette.text2,
  border: palette.border,
  card: palette.surface,
  bg: palette.bg,
  /** Crimson for text, links and outlines (legible on the dark background). */
  primary: palette.crimsonInk,
  crimson: palette.crimson,
  danger: palette.crimsonInk,
  dangerBg: 'rgba(160,1,22,0.22)',
  success: palette.gain,
  successBg: 'rgba(61,220,151,0.10)',
  warnBg: 'rgba(233,89,28,0.14)',
  warn: palette.warm2,
  gain: palette.gain,
  loss: palette.loss,
}

/** Rising: crimson glow; Steady: warm; Fading: grey. */
export const heatTone: Record<HeatLabel, string> = {
  HOT: palette.crimson2,
  WARM: palette.warm,
  COOLING: 'rgba(220,215,215,0.35)',
}
const heatInk: Record<HeatLabel, string> = { HOT: palette.crimsonInk, WARM: palette.warm2, COOLING: palette.text2 }

const riskInk: Record<RiskLevel, string> = {
  LOW: palette.text,
  MODERATE: palette.warm2,
  HIGH: palette.warm,
  VERY_HIGH: palette.crimsonInk,
}

/** A soft radial glow (deep wine to transparent) to sit behind key numbers and charts. */
export function Glow({
  color = palette.wine2,
  opacity = 0.55,
  style,
}: {
  color?: string
  opacity?: number
  style?: StyleProp<ViewStyle>
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={`g${id}`} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={color} stopOpacity={opacity} />
            <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g${id})`} />
      </Svg>
    </View>
  )
}

/** Press feedback: scale to 0.97 with a spring and a light haptic tick (no scale with reduce motion). */
export function usePressFeedback(haptic = true) {
  const motion = useMotion()
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return {
    style,
    onPressIn: () => {
      if (motion) scale.set(withSpring(0.97, { damping: 18, stiffness: 400 }))
    },
    onPressOut: () => {
      scale.set(withSpring(1, { damping: 14, stiffness: 300 }))
    },
    tick: () => {
      if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
    },
  }
}

/**
 * The fill under glass when there is no blur (Android): close to what a dark blur over the space background looks
 * like, at none of the cost.
 */
export const GLASS_TINT = 'rgba(16,4,7,0.62)'

/**
 * Glass: a blur (iOS, or `blur` where asked) or a semi-transparent tint (Android cards: a blur per card is too
 * slow to scroll on low-end phones), a faint gradient fill, and an inner highlight line.
 */
export function GlassFill({ radius, blur = Platform.OS === 'ios' }: { radius: number; blur?: boolean }) {
  return (
    <>
      {blur ? (
        <BlurView intensity={24} tint="dark" style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: GLASS_TINT }]} />
      )}
      <LinearGradient
        colors={glassGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.4, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      <LinearGradient
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: 'absolute', top: 0, left: radius, right: radius, height: 1 }}
      />
    </>
  )
}

export function Pill({ text, fg, bg }: { text: string; fg: string; bg?: string }) {
  return (
    <View style={[styles.pill, { borderColor: fg, backgroundColor: bg ?? 'rgba(255,255,255,0.04)' }]}>
      <Text style={[styles.pillText, { color: fg }]}>{text}</Text>
    </View>
  )
}

/** Rising / Steady / Fading (the API's HOT / WARM / COOLING). */
export const HeatPill = ({ label }: { label: HeatLabel }) => <Pill text={trendWord[label]} fg={heatInk[label]} />

/** The trend pill, "-2.1% vs Solana this week", and an (i) that explains what it means. */
export function Trend({ heat }: { heat: Heat }) {
  const [open, setOpen] = useState(false)
  const vs = vsSolana(heat.relativeStrength)
  return (
    <View style={{ gap: 4 }}>
      <View style={[styles.row, { alignItems: 'center' }]}>
        <HeatPill label={heat.label} />
        {vs ? <Text style={styles.muted}>{vs}</Text> : null}
        <Pressable
          onPress={() => setOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel="What does this mean?"
          hitSlop={14}
        >
          <Text style={{ color: colors.primary, fontFamily: fonts.bodyBold }}>ⓘ</Text>
        </Pressable>
      </View>
      {open ? <Text style={styles.muted}>{TREND_EXPLAINER}</Text> : null}
    </View>
  )
}

/** "+$1.20 (+4.3%)" in gain green, loss red or grey; without `usd`, just "(+4.3%)". */
export function PnL({ usd, pct }: { usd?: number | null; pct: number | null }) {
  useSettings() // re-render when the currency or "hide amounts" changes
  const sign = usd ?? pct
  if (sign == null) return <Text style={styles.muted}>–</Text>
  const up = usd != null ? usd > 0.004 : sign > 0.0004
  const down = usd != null ? usd < -0.004 : sign < -0.0004
  const color = up ? colors.gain : down ? colors.loss : colors.muted
  return (
    <Text style={{ color, fontFamily: fonts.displayMedium, fontWeight: '600' }}>
      {usd != null ? signedUsd(usd) : ''}
      {pct != null ? `${usd != null ? ' ' : ''}(${signedPct(pct)})` : ''}
    </Text>
  )
}

export const RiskPill = ({ level }: { level: RiskLevel }) => <Pill text={riskLabel[level]} fg={riskInk[level]} />

/**
 * A glass card. `accent` draws a glowing strip down the left edge (theme cards: crimson for Rising, warm for
 * Steady, grey for Fading). With `onPress` it scales on press and ticks.
 */
export function Card({
  children,
  onPress,
  onPressIn,
  accent,
  style,
}: PropsWithChildren<{
  onPress?: () => void
  /** Starts work before the tap lands (prefetching the next screen). */
  onPressIn?: () => void
  accent?: string
  style?: StyleProp<ViewStyle>
}>) {
  const press = usePressFeedback()
  const body = (
    <>
      <GlassFill radius={20} />
      {accent ? (
        <>
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: 14,
              bottom: 14,
              width: 3,
              borderRadius: 2,
              backgroundColor: accent,
            }}
          />
          {/* The strip's glow: a shadow, so iOS only; scrolling rows on Android carry no shadow. */}
          {Platform.OS === 'ios' ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 0,
                top: 14,
                bottom: 14,
                width: 3,
                boxShadow: `0 0 14px 2px ${accent}`,
              }}
            />
          ) : null}
        </>
      ) : null}
      {children}
    </>
  )
  if (!onPress) return <View style={[styles.card, style]}>{body}</View>
  return (
    <Pressable
      onPress={() => {
        press.tick()
        onPress()
      }}
      onPressIn={() => {
        onPressIn?.()
        press.onPressIn()
      }}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
    >
      <Animated.View style={[styles.card, style, press.style]}>{body}</Animated.View>
    </Pressable>
  )
}

/** Small uppercase label with wide tracking. */
export function Label({ children, color, testID }: PropsWithChildren<{ color?: string; testID?: string }>) {
  return (
    <Text testID={testID} style={[styles.label, color ? { color } : null]}>
      {children}
    </Text>
  )
}

export function SectionTitle({ children, right }: PropsWithChildren<{ right?: ReactNode }>) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {right}
    </View>
  )
}

export function Banner({ kind, children }: PropsWithChildren<{ kind: 'warn' | 'danger' | 'success' | 'info' }>) {
  const c =
    kind === 'danger'
      ? { bg: colors.dangerBg, fg: colors.danger }
      : kind === 'success'
        ? { bg: 'rgba(255,255,255,0.05)', fg: palette.text }
        : kind === 'warn'
          ? { bg: colors.warnBg, fg: colors.warn }
          : { bg: 'rgba(255,255,255,0.05)', fg: palette.text }
  return (
    <View style={[styles.banner, { backgroundColor: c.bg }]}>
      <Text style={{ color: c.fg, fontFamily: fonts.bodySemi }}>{children}</Text>
    </View>
  )
}

/**
 * Primary: crimson-gradient glass with a soft glow. Secondary: clear glass with a crimson outline.
 * Pressing scales to 0.97 with a light haptic.
 */
export function Button({
  title,
  onPress,
  disabled,
  loading,
  variant = 'primary',
}: {
  title: string
  onPress: () => void
  disabled?: boolean
  loading?: boolean
  variant?: 'primary' | 'secondary'
}) {
  const off = disabled || loading
  const press = usePressFeedback()
  const primary = variant === 'primary'
  return (
    <Pressable
      onPress={() => {
        press.tick()
        onPress()
      }}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
    >
      <Animated.View
        style={[
          styles.button,
          primary ? styles.buttonPrimary : styles.buttonSecondary,
          off && { opacity: 0.45 },
          press.style,
        ]}
      >
        {primary ? (
          <>
            <LinearGradient
              colors={crimsonGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[StyleSheet.absoluteFill, { borderRadius: 16 }]}
            />
            <LinearGradient
              colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 0.6 }}
              style={[StyleSheet.absoluteFill, { borderRadius: 16 }]}
            />
          </>
        ) : (
          <GlassFill radius={16} />
        )}
        {loading ? (
          <ActivityIndicator color={primary ? palette.text : colors.primary} />
        ) : (
          <Text style={[styles.buttonText, !primary && { color: palette.text }]}>{title}</Text>
        )}
      </Animated.View>
    </Pressable>
  )
}

/** Two or three options in a glass track; the selected one is crimson. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  role = 'radio',
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  role?: 'radio' | 'tab'
}) {
  return (
    <View accessibilityRole={role === 'radio' ? 'radiogroup' : 'tablist'} style={styles.segmented}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            onPress={() => {
              if (!on) void Haptics.selectionAsync().catch(() => undefined)
              onChange(o.value)
            }}
            accessibilityRole={role}
            accessibilityState={{ selected: on }}
            style={[styles.segment, on && { backgroundColor: palette.crimson }]}
          >
            {on ? (
              <LinearGradient
                colors={crimsonGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, { borderRadius: 12 }]}
              />
            ) : null}
            <Text style={{ color: on ? palette.text : palette.text2, fontFamily: fonts.bodySemi }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Muted({ children, testID }: PropsWithChildren<{ testID?: string }>) {
  return (
    <Text testID={testID} style={styles.muted}>
      {children}
    </Text>
  )
}

export function Bullets({ items, color }: { items: string[]; color?: string }) {
  return (
    <View style={{ gap: 4 }}>
      {items.map((t, i) => (
        <Text key={i} style={[styles.bullet, color ? { color } : null]}>
          • {t}
        </Text>
      ))}
    </View>
  )
}

export function Loading({ text }: { text: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
      <Muted>{text}</Muted>
    </View>
  )
}

/** While data loads (retrying quietly if the server is waking up or the connection dropped). */
export function LiveLoading({
  failures = 0,
  text = 'Loading live market data…',
}: {
  failures?: number
  text?: string
}) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
      <Muted>{text}</Muted>
      {failures > 0 ? (
        <Muted>The server is waking up or your connection is slow. Retrying by itself; this can take a minute.</Muted>
      ) : null}
    </View>
  )
}

export const styles = StyleSheet.create({
  // Transparent: the space background (app/_layout.tsx) shows behind every screen.
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 18, gap: 14, paddingBottom: 48 },
  card: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderTopColor: palette.borderTop,
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 10,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 24, fontFamily: fonts.display, color: palette.text, letterSpacing: -0.5 },
  h2: { fontSize: 18, fontFamily: fonts.display, color: palette.text, letterSpacing: -0.2 },
  body: { fontSize: 15, fontFamily: fonts.body, color: palette.text, lineHeight: 21 },
  muted: { fontSize: 13, fontFamily: fonts.body, color: palette.text2, lineHeight: 18 },
  bullet: { fontSize: 14, fontFamily: fonts.body, color: palette.text, lineHeight: 20 },
  label: {
    fontSize: 11,
    fontFamily: fonts.bodySemi,
    color: palette.text2,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  bigNumber: { fontSize: 48, fontFamily: fonts.display, color: palette.text, letterSpacing: -1.5 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  pillText: { fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.8, textTransform: 'uppercase' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  sectionTitle: {
    fontSize: 12,
    fontFamily: fonts.bodySemi,
    color: palette.text2,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  banner: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: palette.border },
  button: {
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  buttonPrimary: { boxShadow: '0 6px 24px rgba(209,2,22,0.45)' },
  buttonSecondary: { borderWidth: 1, borderColor: 'rgba(255,107,129,0.45)', backgroundColor: palette.surface },
  buttonText: { color: palette.text, fontFamily: fonts.bodyBold, fontSize: 16, letterSpacing: 0.2 },
  segmented: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderTopColor: palette.borderTop,
    borderRadius: 14,
    padding: 14,
    fontSize: 24,
    fontFamily: fonts.display,
    backgroundColor: palette.surface,
    color: palette.text,
  },
  searchBox: {
    borderWidth: 1,
    borderColor: palette.border,
    borderTopColor: palette.borderTop,
    borderRadius: 16,
    paddingHorizontal: 14,
    minHeight: TAP,
    backgroundColor: palette.surface,
  },
})
