import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Modal, Pressable, Switch, Text, View } from 'react-native'
import { DIGEST_WHEN, digestFor, scheduleDigest } from '@/components/book-sync'
import { useDemoBook } from '@/components/guardian'
import { useSettings } from '@/components/settings-provider'
import { fonts, palette } from '@/components/theme'
import { Button, Glow, Label, Muted, colors, styles } from '@/components/ui'
import { api } from '@/lib/api'
import { bookSummary, changeMap } from '@/lib/summary'

const DAYS = ['', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const hour12 = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`
/** "Sunday at 6 pm" */
export const DIGEST_TIME = `${DAYS[DIGEST_WHEN.weekday]} at ${hour12(DIGEST_WHEN.hour)}`

/** What a digest looks like before there's anything of yours to put in it. */
export const EXAMPLE_DIGEST = {
  title: 'Your orbits this week',
  body: '2 orbits worth $24.10, +$1.30 (+5.7%) this week. Heating up: AI. Cooling down: Meme. No guardian warnings: every moon still passes the safety checks.',
}

/**
 * The weekly digest explained: when it comes, what's in it, a preview of the notification (this week's real
 * one when there is one), and the on/off switch.
 */
export function DigestSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { digest: on, setDigest } = useSettings()
  const { on: demo, purchases, check, prices, warnings } = useDemoBook()
  const narratives = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), staleTime: 5 * 60_000 })
  const live = useMemo(() => {
    if (!demo || !purchases.data) return null
    const s = bookSummary(purchases.data, prices, changeMap(check.data))
    return digestFor(s, warnings, narratives.data?.narratives ?? [])
  }, [demo, purchases.data, prices, check.data, warnings, narratives.data])
  const preview = live ?? EXAMPLE_DIGEST

  const toggle = (next: boolean) => {
    setDigest(next)
    // Switched on here: ask for notification permission now, while it's clearly wanted.
    if (next && live) void scheduleDigest(live).catch(() => undefined)
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }} onPress={onClose} accessibilityLabel="Close" />
      <View
        accessibilityViewIsModal
        testID="digest-sheet"
        style={{
          backgroundColor: palette.surface,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          borderWidth: 1,
          borderColor: palette.border,
          borderTopColor: palette.borderTop,
          padding: 22,
          paddingBottom: 34,
          gap: 14,
          overflow: 'hidden',
        }}
      >
        <Glow opacity={0.45} style={{ top: -120, bottom: undefined, height: 260 }} />
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border }} />
        <Text style={styles.h2}>Weekly digest</Text>
        <Text style={styles.body}>
          Every {DIGEST_TIME}: how your orbits did this week, which themes heated up or cooled down, and any guardian
          warnings.
        </Text>

        <View style={{ gap: 6 }}>
          <Label>{live ? 'This week’s, so far' : 'What it looks like'}</Label>
          {/* A notification, drawn the way Android shows one. */}
          <View
            testID="digest-preview"
            accessibilityLabel={`Notification preview: ${preview.title}. ${preview.body}`}
            style={{
              gap: 4,
              padding: 14,
              borderRadius: 18,
              backgroundColor: 'rgba(255,255,255,0.07)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.1)',
            }}
          >
            <View style={[styles.row, { gap: 6 }]}>
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: palette.crimson }} />
              <Text style={{ color: colors.muted, fontSize: 12 }}>Orbit · {DIGEST_TIME}</Text>
            </View>
            <Text style={{ color: palette.text, fontFamily: fonts.bodyBold }}>{preview.title}</Text>
            <Text style={{ color: palette.text2 }}>{preview.body}</Text>
          </View>
        </View>

        <View style={styles.between}>
          <Text style={[styles.body, { fontFamily: fonts.bodySemi }]}>Send me the weekly digest</Text>
          <Switch
            value={on}
            onValueChange={toggle}
            accessibilityLabel="Weekly digest"
            trackColor={{ false: 'rgba(255,255,255,0.12)', true: palette.crimson }}
            thumbColor={palette.text}
          />
        </View>
        <Muted>A local notification from this phone: nothing is sent to a server. Demo mode orbits only.</Muted>
        <Button title="Done" variant="secondary" onPress={onClose} />
      </View>
    </Modal>
  )
}
