import { useState } from 'react'
import { Alert, Pressable, StyleSheet, Text } from 'react-native'
import { useWallet } from '@/components/wallet-provider'
import { fonts, palette, TAP } from '@/components/theme'
import { usePressFeedback } from '@/components/ui'
import Animated from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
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

  const press = usePressFeedback()
  return (
    <Pressable
      onPress={() => {
        press.tick()
        void onPress()
      }}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      disabled={busy}
      accessibilityRole="button"
    >
      <Animated.View
        style={[
          {
            minHeight: TAP - 4,
            paddingHorizontal: 14,
            borderRadius: 999,
            justifyContent: 'center',
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: account ? palette.border : 'transparent',
            borderTopColor: palette.borderTop,
            backgroundColor: palette.surface,
          },
          !account && { boxShadow: '0 4px 18px rgba(209,2,22,0.45)' },
          busy && { opacity: 0.6 },
          press.style,
        ]}
      >
        {!account ? (
          <LinearGradient
            colors={[palette.crimson, palette.crimson2]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <Text style={{ color: palette.text, fontFamily: fonts.bodySemi, fontSize: 13 }}>
          {busy
            ? '…'
            : account
              ? `${account.instant ? 'Demo account' : shortAddress(account.address)} · ${account.instant ? 'Sign out' : 'Disconnect'}`
              : 'Connect wallet'}
        </Text>
      </Animated.View>
    </Pressable>
  )
}
