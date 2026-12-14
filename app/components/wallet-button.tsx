import { useState } from 'react'
import { Alert, Pressable, Text } from 'react-native'
import { useWallet } from '@/components/wallet-provider'
import { colors, styles } from '@/components/ui'
import { shortAddress } from '@/lib/format'
import { describeMwaError } from '@/lib/mwa'

/** Connect / disconnect with Mobile Wallet Adapter (components/wallet-provider.tsx). */
export function WalletButton() {
  const { account, connect, disconnect } = useWallet()
  const [busy, setBusy] = useState(false)

  async function onPress() {
    setBusy(true)
    try {
      if (account?.instant) {
        const ok = await new Promise<boolean>((resolve) =>
          Alert.alert(
            'Sign out of the demo account?',
            'Its demo coins and USDC stay on devnet, but this phone forgets the account, so you can’t use them again.',
            [
              { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Sign out', style: 'destructive', onPress: () => resolve(true) },
            ],
            { cancelable: true, onDismiss: () => resolve(false) },
          ),
        )
        if (ok) await disconnect()
      } else if (account) await disconnect()
      else await connect()
    } catch (e) {
      Alert.alert('Wallet', describeMwaError(e))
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
        {busy
          ? '…'
          : account
            ? `${account.instant ? 'Demo account' : shortAddress(account.address)} · ${account.instant ? 'Sign out' : 'Disconnect'}`
            : 'Connect wallet'}
      </Text>
    </Pressable>
  )
}
