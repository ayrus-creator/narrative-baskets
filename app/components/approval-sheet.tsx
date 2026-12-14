import { createContext, PropsWithChildren, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { palette } from '@/components/theme'
import { Button, Glow, Label, colors, styles } from '@/components/ui'
import type { ApprovalSummary } from '@/lib/instant'

type Ask = (summary: ApprovalSummary) => Promise<boolean>

const ApprovalContext = createContext<Ask>(async () => false)

/** Ask the user to approve a transaction signed by the in-app "Try instantly" account. */
export const useApproval = () => useContext(ApprovalContext)

/** The app's own approval bottom sheet: what you pay, what you get, Approve / Cancel. */
export function ApprovalProvider({ children }: PropsWithChildren) {
  const [summary, setSummary] = useState<ApprovalSummary | null>(null)
  const resolver = useRef<((ok: boolean) => void) | null>(null)

  const ask = useCallback<Ask>(
    (s) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false)
        resolver.current = resolve
        setSummary(s)
      }),
    [],
  )
  const answer = (ok: boolean) => {
    resolver.current?.(ok)
    resolver.current = null
    setSummary(null)
  }
  const value = useMemo(() => ask, [ask])

  return (
    <ApprovalContext.Provider value={value}>
      {children}
      <Modal visible={!!summary} transparent animationType="slide" onRequestClose={() => answer(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
          onPress={() => answer(false)}
          accessibilityLabel="Cancel"
        />
        {summary ? (
          <View
            accessibilityViewIsModal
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
            <View
              style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border }}
            />
            <Text style={styles.h2}>{summary.title}</Text>
            <View style={{ gap: 4 }}>
              <Label>You pay</Label>
              <Text style={[styles.h2, { fontSize: 22 }]}>{summary.pay}</Text>
            </View>
            <View style={{ gap: 4 }}>
              <Label>You get</Label>
              {summary.get.map((g) => (
                <Text key={g} style={styles.body}>
                  {g}
                </Text>
              ))}
            </View>
            <Text style={styles.muted}>
              {summary.note ?? 'Demo account on Solana devnet (play money). Network fees are paid by the demo.'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button title="Cancel" variant="secondary" onPress={() => answer(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Approve" onPress={() => answer(true)} />
              </View>
            </View>
          </View>
        ) : null}
      </Modal>
    </ApprovalContext.Provider>
  )
}
