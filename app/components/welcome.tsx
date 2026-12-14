import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { ErrorBox } from '@/components/error-box'
import { useMode } from '@/components/mode-provider'
import { ChromeCoin } from '@/components/chrome-coin'
import { fonts, palette } from '@/components/theme'
import { Button, Glow, Label, colors, styles } from '@/components/ui'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
import { plainError, type PlainError } from '@/lib/errors'

export const WELCOMED_KEY = 'narrative-baskets:welcomed:v1'

/** Whether to show the first-run screen: Demo mode, no account yet, never dismissed. */
export function useFirstRun() {
  const { isDemo } = useMode()
  const { account } = useWallet()
  const q = useQuery({
    queryKey: ['welcomed'],
    queryFn: async () => (await AsyncStorage.getItem(WELCOMED_KEY).catch(() => null)) === '1',
  })
  return isDemo && !account && q.data === false
}

/**
 * First run (Demo mode): "Try it now" makes an in-app devnet account and funds it with 10 demo USDC in one
 * tap; "Connect your wallet" is the standard Mobile Wallet Adapter path.
 */
export function Welcome() {
  const { connect, tryInstantly, instantAllowed } = useWallet()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<'try' | 'connect' | null>(null)
  const [error, setError] = useState<PlainError | null>(null)

  async function done() {
    await AsyncStorage.setItem(WELCOMED_KEY, '1').catch(() => undefined)
    queryClient.setQueryData(['welcomed'], true)
  }

  async function tryNow() {
    setBusy('try')
    setError(null)
    try {
      const account = await tryInstantly()
      try {
        await api.demoFaucet(account.address)
      } catch (e) {
        // Already funded (a returning demo account) is fine; anything else: say so, keep going.
        const p = plainError(e)
        if (!/plenty/.test(p.text)) setError({ ...p, text: `Your demo account is ready, but: ${p.text}` })
      }
      await queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
      await done()
    } catch (e) {
      setError(plainError(e))
    } finally {
      setBusy(null)
    }
  }

  async function connectWallet() {
    setBusy('connect')
    setError(null)
    try {
      await connect()
      await done()
    } catch (e) {
      setError(plainError(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <View style={{ gap: 16, paddingVertical: 8 }}>
      <View
        style={{ height: 230, alignItems: 'center', justifyContent: 'center' }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Glow opacity={0.85} style={{ left: -60, right: -60, top: -20, bottom: -20 }} />
        <ChromeCoin symbol="SOL" size={74} spin delay={0} style={{ position: 'absolute', left: '12%', top: 28 }} />
        <ChromeCoin symbol="AI" size={112} spin delay={1200} />
        <ChromeCoin
          symbol="MEME"
          size={64}
          spin
          delay={2600}
          style={{ position: 'absolute', right: '12%', bottom: 26 }}
        />
      </View>
      <Label color={palette.warm2}>Solana themes · safety-checked</Label>
      <Text style={[styles.title, { fontSize: 34, lineHeight: 38, letterSpacing: -1 }]}>
        Buy a whole crypto theme. Only the safe coins.
      </Text>
      <Text style={[styles.body, { color: palette.text2 }]}>
        We pick today’s Solana themes from live market data, keep only coins that pass our safety checks, and let you
        buy the whole basket in one tap. This demo uses play money on Solana devnet.
      </Text>
      {instantAllowed ? (
        <View style={{ gap: 8 }}>
          <Button
            title="Try it now (no wallet needed)"
            onPress={() => void tryNow()}
            loading={busy === 'try'}
            disabled={busy !== null}
          />
          <Text style={[styles.muted, { textAlign: 'center' }]}>
            Creates a demo account on this phone with 10 demo USDC.
          </Text>
        </View>
      ) : null}
      <Button
        title="Connect your wallet"
        variant="secondary"
        onPress={() => void connectWallet()}
        loading={busy === 'connect'}
        disabled={busy !== null}
      />
      {error ? <ErrorBox error={error} /> : null}
      <Pressable
        onPress={() => void done()}
        accessibilityRole="button"
        hitSlop={8}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <Text style={{ color: colors.muted, textAlign: 'center', fontFamily: fonts.bodyMedium }}>
          Just look around first ›
        </Text>
      </Pressable>
    </View>
  )
}
