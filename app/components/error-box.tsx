import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { fonts } from '@/components/theme'
import { colors } from '@/components/ui'
import type { PlainError } from '@/lib/errors'

/** A plain-English error; the technical detail stays folded under "Show details". */
export function ErrorBox({ error, children }: { error: PlainError; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <View
      style={{
        backgroundColor: colors.dangerBg,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,107,129,0.25)',
        padding: 14,
        gap: 8,
      }}
    >
      <Text style={{ color: colors.text, fontFamily: fonts.bodySemi }}>{error.text}</Text>
      {children}
      {error.detail ? (
        <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" hitSlop={14}>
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
