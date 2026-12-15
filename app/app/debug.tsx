import { Stack } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native'
import { useMode } from '@/components/mode-provider'
import { Banner, Button, Card, Muted, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { useWallet } from '@/components/wallet-provider'
import { fonts } from '@/components/theme'
import { solscanTx } from '@/lib/format'
import { describeMwaError, loadExperiments, MwaExperiments, saveExperiments } from '@/lib/mwa'
import { BuyModePref, loadBuyMode, saveBuyMode } from '@/lib/per-coin'
import { memoTransaction, onMwaLog, SMOKE_TEST_MEMO } from '@/lib/smoke-test'
import { useScrollPause } from '@/lib/scroll-activity'

const EXPERIMENTS: [keyof MwaExperiments, string][] = [
  ['visibleAuthorize', 'Visible authorize: skip the stored token, so the wallet shows its connect screen'],
  ['skipCapabilities', 'Skip get_capabilities: sign right after authorize'],
  ['signFirst', 'Sign only (sign_transactions), then the app sends it'],
  ['omitMinContextSlot', 'Leave out min_context_slot (the old behaviour; Phantom hangs without it)'],
]

type Result = { ok: true; signature: string; ms: number } | { ok: false; error: string; ms: number }

/**
 * Debug: send ONE trivial transaction (Memo "narrative-baskets test", legacy, no lookup tables, fresh
 * blockhash) through the same signing path as the swaps, with a timed log of every wallet step.
 */
export default function DebugScreen() {
  const scrollPause = useScrollPause()
  const wallet = useWallet()
  const { isDemo } = useMode()
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<string[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const started = useRef(0)
  const [mode, setMode] = useState<BuyModePref>({ perCoin: false })

  const [x, setX] = useState<MwaExperiments>({})

  useEffect(() => {
    loadBuyMode(AsyncStorage).then(setMode)
    loadExperiments(AsyncStorage).then(setX)
  }, [])

  function setExperiment(key: keyof MwaExperiments, value: boolean) {
    const next = { ...x, [key]: value }
    setX(next)
    saveExperiments(AsyncStorage, next).catch(() => undefined)
  }

  function setSimpleRoutes(simpleRoutes: boolean) {
    const next = { ...mode, simpleRoutes }
    setMode(next)
    saveBuyMode(AsyncStorage, next).catch(() => undefined)
  }

  useEffect(
    () =>
      onMwaLog((line) => {
        if (!started.current) return
        setLines((l) => [...l, `+${((Date.now() - started.current) / 1000).toFixed(1)} s  ${line}`])
      }),
    [],
  )

  async function run() {
    if (!wallet.account) return
    setBusy(true)
    setResult(null)
    setLines([])
    started.current = Date.now()
    const note = (line: string) =>
      setLines((l) => [...l, `+${((Date.now() - started.current) / 1000).toFixed(1)} s  ${line}`])
    try {
      note('fetching a blockhash')
      const { blockhash, lastValidBlockHeight } = await wallet.latestBlockhash()
      const tx = memoTransaction(wallet.account.address, blockhash, lastValidBlockHeight)
      note(`memo transaction built: legacy, ${tx.length} bytes, no lookup tables`)
      const r = await wallet.signAndSendSerialized([tx])
      const o = r.outcomes[0]
      setResult(
        o?.signature
          ? { ok: true, signature: o.signature, ms: Date.now() - started.current }
          : { ok: false, error: o?.error ?? 'no signature returned', ms: Date.now() - started.current },
      )
    } catch (e) {
      setResult({ ok: false, error: describeMwaError(e), ms: Date.now() - started.current })
    } finally {
      started.current = 0
      setBusy(false)
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Wallet test' }} />
      <ScrollView {...scrollPause} style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.between}>
          <Muted>Wallet</Muted>
          <WalletButton />
        </View>
        <Card>
          <Text style={styles.h2}>Wallet smoke test</Text>
          <Muted>
            Sends ONE tiny transaction from your wallet: a memo &quot;{SMOKE_TEST_MEMO}&quot; (network fee about
            0.000005 SOL, nothing else). It goes through the same signing path as the swaps, so it shows whether the
            wallet can sign anything from this app, and how long each step takes.
          </Muted>
          <Button
            title={busy ? 'Waiting for your wallet…' : 'Test wallet'}
            onPress={run}
            loading={busy}
            disabled={!wallet.account}
          />
          {!wallet.account ? <Muted>Connect a wallet first.</Muted> : null}
        </Card>
        <Card>
          <Text style={styles.h2}>Wallet experiments</Text>
          <Muted>
            Saved on this phone. They apply to the Test wallet button AND to buying. All off is the normal path.
          </Muted>
          {EXPERIMENTS.map(([key, label]) => (
            <View key={key} style={styles.between}>
              <Text style={[styles.body, { flex: 1 }]}>{label}</Text>
              <Switch value={!!x[key]} onValueChange={(v) => setExperiment(key, v)} accessibilityLabel={label} />
            </View>
          ))}
        </Card>
        <Card>
          <Text style={styles.h2}>Swap routes</Text>
          <View style={styles.between}>
            <Text style={[styles.body, { flex: 1 }]}>Simple routes: legacy swaps without lookup tables</Text>
            <Switch
              value={!!mode.simpleRoutes}
              onValueChange={setSimpleRoutes}
              accessibilityLabel="Simple routes: legacy swaps without lookup tables"
            />
          </View>
          <Muted>
            For testing a wallet that hangs on the normal swaps. Each coin gets a route with fewer hops that fits in one
            legacy transaction. Prices can be a little worse. Turn on &quot;Approve each coin separately&quot; too, to
            send one swap at a time.
          </Muted>
        </Card>
        {result ? (
          result.ok ? (
            <Banner kind="success">The wallet signed and sent it in {(result.ms / 1000).toFixed(1)} s.</Banner>
          ) : (
            <Banner kind="danger">
              Failed after {(result.ms / 1000).toFixed(1)} s: {result.error}
            </Banner>
          )
        ) : null}
        {result?.ok ? (
          <Pressable onPress={() => Linking.openURL(solscanTx(result.signature, isDemo))} accessibilityRole="link">
            <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>View on Solscan ›</Text>
          </Pressable>
        ) : null}
        {lines.length ? (
          <Card>
            <Text style={styles.h2}>Steps</Text>
            {lines.map((l, i) => (
              <Text key={i} style={{ fontFamily: 'monospace', fontSize: 12, color: colors.muted }}>
                {l}
              </Text>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </>
  )
}
