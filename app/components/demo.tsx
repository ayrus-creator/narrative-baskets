import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Alert, Linking, Pressable, Text, View } from 'react-native'
import { useIdentity } from '@/components/identity'
import { useMode } from '@/components/mode-provider'
import { Banner, Button, colors, styles } from '@/components/ui'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { solscanTx } from '@/lib/format'

/** "Demo (devnet)" / "Real (mainnet)". */
export function ModeSwitch() {
  const { mode, setMode } = useMode()
  const option = (m: 'demo' | 'real', label: string) => {
    const on = mode === m
    return (
      <Pressable
        key={m}
        onPress={() => setMode(m)}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        style={{
          flex: 1,
          paddingVertical: 10,
          alignItems: 'center',
          borderRadius: 8,
          backgroundColor: on ? colors.primary : 'transparent',
        }}
      >
        <Text style={{ color: on ? '#fff' : colors.primary, fontWeight: '700' }}>{label}</Text>
      </Pressable>
    )
  }
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: 'row',
        gap: 4,
        padding: 4,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.primary,
        backgroundColor: '#fff',
      }}
    >
      {option('demo', 'Demo (devnet)')}
      {option('real', 'Real (mainnet)')}
    </View>
  )
}

/** Shown on every screen in Demo mode. */
export function DemoBanner() {
  const { isDemo } = useMode()
  if (!isDemo) return null
  return <Banner kind="warn">Demo mode: devnet play money</Banner>
}

/** Demo USDC per faucet drip; Seeker Genesis Token holders get more (server config.demo). */
export const FAUCET_USDC = 10
export const SEEKER_FAUCET_USDC = 25

/**
 * "Get 10 demo USDC": the server's treasury mints it to the connected wallet (no SOL needed). Seeker perk:
 * a wallet holding a Seeker Genesis Token gets 25 (the server checks the token on mainnet).
 */
export function FaucetButton({ variant = 'secondary' }: { variant?: 'primary' | 'secondary' }) {
  const { account, connect } = useWallet()
  const seeker = useIdentity()?.seeker === true
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  async function onPress() {
    setBusy(true)
    try {
      const owner = account?.address ?? (await connect()).address
      const r = await api.demoFaucet(owner)
      await queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
      const perk = r.seeker ? ' (Seeker perk)' : ''
      Alert.alert('Demo USDC sent', `${r.amount} demo USDC arrived${perk}. You now hold ${r.balance} demo USDC.`, [
        { text: 'View on Solscan', onPress: () => void Linking.openURL(solscanTx(r.signature, true)) },
        { text: 'OK' },
      ])
    } catch (e) {
      Alert.alert('Demo USDC', plainError(e).text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      title={seeker ? `Get ${SEEKER_FAUCET_USDC} demo USDC (Seeker perk)` : `Get ${FAUCET_USDC} demo USDC`}
      onPress={onPress}
      loading={busy}
      variant={variant}
    />
  )
}

/** One line under the faucet: why no SOL is needed. */
export function DemoFeesNote() {
  return (
    <Text style={styles.muted}>
      Play money on Solana devnet. The demo treasury pays every network fee and account rent, so your wallet needs no
      SOL.
    </Text>
  )
}

/**
 * "No wallet? Try instantly" (Demo mode only): an in-app devnet account with its own approval sheet, for anyone
 * without a Mobile Wallet Adapter wallet. "Connect wallet" stays the main way in.
 */
export function TryInstantly() {
  const { isDemo } = useMode()
  const { account, instantAllowed, tryInstantly } = useWallet()
  const [busy, setBusy] = useState(false)
  if (!isDemo || !instantAllowed || account) return null
  async function onPress() {
    setBusy(true)
    try {
      await tryInstantly()
    } catch (e) {
      Alert.alert('Demo account', plainError(e).text)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" hitSlop={8}>
      <Text style={{ color: colors.primary, fontWeight: '600' }}>
        {busy ? 'Creating a demo account…' : 'No wallet? Try instantly ›'}
      </Text>
    </Pressable>
  )
}
