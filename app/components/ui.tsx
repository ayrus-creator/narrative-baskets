import { PropsWithChildren, ReactNode, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSettings } from '@/components/settings-provider'
import type { Heat, HeatLabel, RiskLevel } from '@/lib/api'
import { riskLabel, signedPct, signedUsd, TREND_EXPLAINER, trendWord, vsSolana } from '@/lib/format'

export const colors = {
  text: '#111418',
  muted: '#5b6470',
  border: '#dde1e6',
  card: '#ffffff',
  bg: '#f4f5f7',
  primary: '#4b3fd8',
  danger: '#b3261e',
  dangerBg: '#fdecea',
  success: '#1b6b30',
  successBg: '#e7f5ea',
  warnBg: '#fff4d6',
  warn: '#7a5300',
}

const heatColors: Record<HeatLabel, { bg: string; fg: string }> = {
  HOT: { bg: '#fde2e1', fg: '#a1251b' },
  WARM: { bg: '#fff0d6', fg: '#8a5300' },
  COOLING: { bg: '#e3edfb', fg: '#24508f' },
}

const riskColors: Record<RiskLevel, { bg: string; fg: string }> = {
  LOW: { bg: '#e7f5ea', fg: '#1b6b30' },
  MODERATE: { bg: '#fff4d6', fg: '#7a5300' },
  HIGH: { bg: '#fde9d9', fg: '#8f3b00' },
  VERY_HIGH: { bg: '#fde2e1', fg: '#a1251b' },
}

export function Pill({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color: fg }]}>{text}</Text>
    </View>
  )
}

/** Rising / Steady / Fading (the API's HOT / WARM / COOLING). */
export const HeatPill = ({ label }: { label: HeatLabel }) => <Pill text={trendWord[label]} {...heatColors[label]} />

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
          hitSlop={10}
        >
          <Text style={{ color: colors.primary, fontWeight: '700' }}>ⓘ</Text>
        </Pressable>
      </View>
      {open ? <Text style={styles.muted}>{TREND_EXPLAINER}</Text> : null}
    </View>
  )
}

/** "+$1.20 (+4.3%)" in green, red or grey; without `usd`, just "(+4.3%)". */
export function PnL({ usd, pct }: { usd?: number | null; pct: number | null }) {
  useSettings() // re-render when the currency or "hide amounts" changes
  const sign = usd ?? pct
  if (sign == null) return <Text style={styles.muted}>–</Text>
  const up = usd != null ? usd > 0.004 : sign > 0.0004
  const down = usd != null ? usd < -0.004 : sign < -0.0004
  const color = up ? colors.success : down ? colors.danger : colors.muted
  return (
    <Text style={{ color, fontWeight: '700' }}>
      {usd != null ? signedUsd(usd) : ''}
      {pct != null ? `${usd != null ? ' ' : ''}(${signedPct(pct)})` : ''}
    </Text>
  )
}

export const RiskPill = ({ level }: { level: RiskLevel }) => <Pill text={riskLabel[level]} {...riskColors[level]} />

export function Card({ children, onPress }: PropsWithChildren<{ onPress?: () => void }>) {
  if (!onPress) return <View style={styles.card}>{children}</View>
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
    >
      {children}
    </Pressable>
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
        ? { bg: colors.successBg, fg: colors.success }
        : kind === 'warn'
          ? { bg: colors.warnBg, fg: colors.warn }
          : { bg: '#eceafd', fg: colors.primary }
  return (
    <View style={[styles.banner, { backgroundColor: c.bg }]}>
      <Text style={{ color: c.fg, fontWeight: '600' }}>{children}</Text>
    </View>
  )
}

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
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      style={({ pressed }) => [
        styles.button,
        variant === 'secondary' ? styles.buttonSecondary : { backgroundColor: colors.primary },
        off && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'secondary' ? colors.primary : '#fff'} />
      ) : (
        <Text style={[styles.buttonText, variant === 'secondary' && { color: colors.primary }]}>{title}</Text>
      )}
    </Pressable>
  )
}

export function Muted({ children }: PropsWithChildren) {
  return <Text style={styles.muted}>{children}</Text>
}

export function Bullets({ items, color }: { items: string[]; color?: string }) {
  return (
    <View style={{ gap: 2 }}>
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
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  h2: { fontSize: 17, fontWeight: '700', color: colors.text },
  body: { fontSize: 15, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  bullet: { fontSize: 14, color: colors.text, lineHeight: 20 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  banner: { padding: 12, borderRadius: 10 },
  button: { paddingVertical: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  buttonSecondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.primary },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  searchBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 20,
    backgroundColor: '#fff',
    color: colors.text,
  },
})
