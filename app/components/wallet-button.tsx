import { useState } from 'react'
import { Alert, Pressable, Text } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { colors, styles } from '@/components/ui'
import { shortAddress } from '@/lib/format'

/** Connect / disconnect with Mobile Wallet Adapter (through the template's Seeker Connect provider). */
export function WalletButton() {
  const { account, connect, disconnect } = useSeekerWallet()
  const [busy, setBusy] = useState(false)

  async function onPress() {
    setBusy(true)
    try {
      if (account) await disconnect()
      else await connect()
    } catch (e) {
      Alert.alert('Wallet', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.pill,
        {
          borderWidth: 1,
          borderColor: colors.primary,
          paddingHorizontal: 12,
          paddingVertical: 8,
          backgroundColor: account ? '#fff' : colors.primary,
        },
        (pressed || busy) && { opacity: 0.6 },
      ]}
    >
      <Text style={{ color: account ? colors.primary : '#fff', fontWeight: '700' }}>
        {busy ? '…' : account ? `${shortAddress(account.address)} · Disconnect` : 'Connect wallet'}
      </Text>
    </Pressable>
  )
}
