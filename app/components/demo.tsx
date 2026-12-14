import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Alert, Linking, Pressable, Text, View } from 'react-native'
import { useMode } from '@/components/mode-provider'
import { Banner, Button, colors, styles } from '@/components/ui'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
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

/** "Get 10 demo USDC": the server's treasury mints it to the connected wallet (no SOL needed). */
export function FaucetButton({ variant = 'secondary' }: { variant?: 'primary' | 'secondary' }) {
  const { account, connect } = useWallet()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  async function onPress() {
    setBusy(true)
    try {
      const owner = account?.address ?? (await connect()).address
      const r = await api.demoFaucet(owner)
      await queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
      Alert.alert('Demo USDC sent', `${r.amount} demo USDC arrived. You now hold ${r.balance} demo USDC.`, [
        { text: 'View on Solscan', onPress: () => void Linking.openURL(solscanTx(r.signature, true)) },
        { text: 'OK' },
      ])
    } catch (e) {
      Alert.alert('Faucet', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return <Button title="Get 10 demo USDC" onPress={onPress} loading={busy} variant={variant} />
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
