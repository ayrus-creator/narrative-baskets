import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { colors } from '@/components/ui'
import type { PlainError } from '@/lib/errors'

/** A plain-English error; the technical detail stays folded under "Show details". */
export function ErrorBox({ error, children }: { error: PlainError; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <View style={{ backgroundColor: colors.dangerBg, borderRadius: 10, padding: 12, gap: 8 }}>
      <Text style={{ color: colors.danger, fontWeight: '600' }}>{error.text}</Text>
      {children}
      {error.detail ? (
        <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" hitSlop={8}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{open ? 'Hide details' : 'Show details'}</Text>
        </Pressable>
      ) : null}
      {open && error.detail ? (
        <Text selectable style={{ color: colors.muted, fontSize: 12 }}>
          {error.detail}
        </Text>
      ) : null}
    </View>
  )
}
