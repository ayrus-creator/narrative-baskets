import { Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useWallet } from '@/components/wallet-provider'
import { Banner, Button, Card, Muted, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { api, SOL_MINT, SwapBuild, SwapStatus, USDC_MINT } from '@/lib/api'
import {
  amount,
  base64ToBytes,
  costPct,
  legResults,
  parseAmount,
  settled,
  solscanAccount,
  solscanTx,
  usd,
} from '@/lib/format'
import { describeMwaError } from '@/lib/mwa'

/** Transactions expire ~60-90 s after the server builds them; rebuild before signing if older than this. */
const MAX_BUILD_AGE_MS = 40_000
const POLL_MS = 2_500
const POLL_FOR_MS = 90_000

type Phase =
  | { kind: 'form' }
  | { kind: 'building' }
  | { kind: 'preview'; build: SwapBuild; refreshed?: boolean }
  | { kind: 'signing'; build: SwapBuild }
  | {
      kind: 'sent'
      build: SwapBuild
      /** One per ready leg; '' where nothing was sent. */
      signatures: string[]
      sendErrors: (string | undefined)[]
      statuses: SwapStatus[]
      done: boolean
      sentAt: number
    }

export default function BuyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const wallet = useWallet()
  const [asset, setAsset] = useState<'USDC' | 'SOL'>('USDC')
  const [text, setText] = useState('5')
  const [phase, setPhase] = useState<Phase>({ kind: 'form' })
  const [error, setError] = useState<string | null>(null)
  const parsed = parseAmount(text)

  async function build(): Promise<SwapBuild | null> {
    if (!wallet.account || !parsed.ok) return null
    setError(null)
    try {
      return await api.buildSwap({
        userPublicKey: wallet.account.address,
        inputMint: asset === 'USDC' ? USDC_MINT : SOL_MINT,
        amountUsd: parsed.value,
        categoryId: id,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return null
    }
  }

  async function preview() {
    setPhase({ kind: 'building' })
    const b = await build()
    setPhase(b ? { kind: 'preview', build: b } : { kind: 'form' })
  }

  async function confirm(b: SwapBuild) {
    // Stale transactions would expire in the wallet: rebuild and ask again.
    if (Date.now() - Date.parse(b.builtAt) > MAX_BUILD_AGE_MS) {
      setPhase({ kind: 'building' })
      const fresh = await build()
      setPhase(fresh ? { kind: 'preview', build: fresh, refreshed: true } : { kind: 'form' })
      return
    }
    setError(null)
    setPhase({ kind: 'signing', build: b })
    try {
      // ONE Mobile Wallet Adapter session for every swap (batched to the wallet's limit inside it).
      const outcomes = await wallet.signAndSendSerialized(b.transactions.map(base64ToBytes))
      const signatures = outcomes.map((o) => o.signature ?? '')
      const sendErrors = outcomes.map((o) => o.error)
      setPhase({ kind: 'sent', build: b, signatures, sendErrors, statuses: [], done: false, sentAt: Date.now() })
    } catch (e) {
      setError(
        `The wallet didn't complete the request: ${describeMwaError(e)} ` +
          `If some swaps were sent, they show in your wallet's activity.`,
      )
      setPhase({ kind: 'preview', build: b })
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Buy basket' }} />
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Banner kind="danger">Real money, use small amounts. Swaps run on Solana mainnet and can’t be undone.</Banner>

        <View style={styles.between}>
          <Muted>Wallet</Muted>
          <WalletButton />
        </View>

        {error ? <Banner kind="danger">{error}</Banner> : null}

        {phase.kind === 'form' || phase.kind === 'building' ? (
          <AmountForm
            asset={asset}
            setAsset={setAsset}
            text={text}
            setText={setText}
            error={parsed.ok ? null : parsed.error}
            canSubmit={!!wallet.account && parsed.ok}
            busy={phase.kind === 'building'}
            onSubmit={preview}
            connected={!!wallet.account}
          />
        ) : null}

        {phase.kind === 'preview' || phase.kind === 'signing' ? (
          <Preview
            build={phase.build}
            refreshed={phase.kind === 'preview' && phase.refreshed}
            signing={phase.kind === 'signing'}
            onConfirm={() => confirm(phase.build)}
            onCancel={() => setPhase({ kind: 'form' })}
          />
        ) : null}

        {phase.kind === 'sent' ? <Results phase={phase} setPhase={setPhase} /> : null}
      </ScrollView>
    </>
  )
}

function AmountForm(p: {
  asset: 'USDC' | 'SOL'
  setAsset: (a: 'USDC' | 'SOL') => void
  text: string
  setText: (t: string) => void
  error: string | null
  canSubmit: boolean
  busy: boolean
  connected: boolean
  onSubmit: () => void
}) {
  return (
    <Card>
      <Text style={styles.h2}>Pay with</Text>
      <View style={styles.row}>
        {(['USDC', 'SOL'] as const).map((a) => (
          <Pressable
            key={a}
            onPress={() => p.setAsset(a)}
            accessibilityRole="radio"
            accessibilityState={{ selected: p.asset === a }}
            style={[
              styles.pill,
              {
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderWidth: 1,
                borderColor: colors.primary,
                backgroundColor: p.asset === a ? colors.primary : '#fff',
              },
            ]}
          >
            <Text style={{ color: p.asset === a ? '#fff' : colors.primary, fontWeight: '700' }}>{a}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.h2}>Amount (USD)</Text>
      <TextInput
        value={p.text}
        onChangeText={p.setText}
        keyboardType="decimal-pad"
        style={styles.input}
        placeholder="5"
        accessibilityLabel="Amount in US dollars"
      />
      <Muted>{p.error ?? 'Between $1 and $1,000. Slippage is capped at 1% per coin.'}</Muted>
      {!p.connected ? <Muted>Connect a wallet to continue.</Muted> : null}
      <Button title="Preview" onPress={p.onSubmit} disabled={!p.canSubmit} loading={p.busy} />
    </Card>
  )
}

function Preview({
  build,
  refreshed,
  signing,
  onConfirm,
  onCancel,
}: {
  build: SwapBuild
  refreshed?: boolean
  signing: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = build.totals
  return (
    <>
      {refreshed ? (
        <Banner kind="info">
          Prices were refreshed because the last quote was getting old. Check the numbers and confirm again.
        </Banner>
      ) : null}
      {build.warnings.map((w, i) => (
        <Banner key={i} kind="warn">
          {w}
        </Banner>
      ))}
      <Card>
        <Text style={styles.h2}>
          You pay {amount(build.input.amount)} {build.input.asset} ({usd(t.usdIn)})
        </Text>
        <Muted>
          Network fees ≈ {amount(t.networkFeeSol)} SOL
          {t.accountRentSol > 0
            ? ` · token accounts for coins you don't hold yet ≈ ${amount(t.accountRentSol)} SOL (rent, refundable when you close them)`
            : ''}
        </Muted>
        <Muted>
          {t.readyLegs} swaps, signed together in one wallet request
          {t.failedLegs ? ` · ${t.failedLegs} coin(s) left out` : ''}
        </Muted>
      </Card>
      <SectionTitle>You get (estimated)</SectionTitle>
      {build.legs.map((l) => (
        <Card key={l.coinId}>
          <View style={styles.between}>
            <Text style={styles.h2}>{l.symbol}</Text>
            <Text style={styles.body}>{usd(l.usdIn)}</Text>
          </View>
          {l.status === 'ready' ? (
            <>
              <Text style={styles.body}>
                ≈ {amount(l.expectedOut)} {l.symbol} <Text style={styles.muted}>(at least {amount(l.minimumOut)})</Text>
              </Text>
              <Muted>
                Price impact {costPct(l.priceImpact)} · {l.route.join(' › ')}
              </Muted>
            </>
          ) : (
            <Text style={{ color: colors.danger }}>Left out: {l.error}</Text>
          )}
        </Card>
      ))}
      <Button
        title={signing ? 'Waiting for your wallet…' : `Confirm and sign ${t.readyLegs} swaps`}
        onPress={onConfirm}
        loading={signing}
      />
      <Button title="Back" variant="secondary" onPress={onCancel} disabled={signing} />
    </>
  )
}

function Results({ phase, setPhase }: { phase: Extract<Phase, { kind: 'sent' }>; setPhase: (p: Phase) => void }) {
  const { build, signatures, sendErrors, statuses } = phase
  const results = legResults(build.legs, signatures, statuses, sendErrors)
  const allSettled = results.every(settled)

  useEffect(() => {
    if (phase.done) return
    const timer = setInterval(async () => {
      try {
        const sent = signatures.filter(Boolean)
        const r = sent.length ? await api.swapStatus(sent) : { statuses: [] }
        const next = legResults(build.legs, signatures, r.statuses, sendErrors)
        const done = next.every(settled) || Date.now() - phase.sentAt > POLL_FOR_MS
        setPhase({ ...phase, statuses: r.statuses, done })
      } catch {
        // Keep polling; a transient server error shouldn't end tracking.
      }
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [phase, signatures, sendErrors, build.legs, setPhase])

  const ok = results.filter((r) => r.state === 'confirmed').length
  const failed = results.filter((r) => r.state === 'failed' || r.state === 'not_sent').length

  return (
    <>
      {allSettled ? (
        failed ? (
          <Banner kind="danger">
            {ok} of {results.length} swaps confirmed, {failed} failed. See below.
          </Banner>
        ) : (
          <Banner kind="success">All {ok} swaps confirmed.</Banner>
        )
      ) : phase.done ? (
        <Banner kind="warn">Some swaps haven’t confirmed yet. Check them on Solscan.</Banner>
      ) : (
        <Banner kind="info">Sent. Waiting for confirmations…</Banner>
      )}
      {results.map((r) => (
        <Card key={r.leg.coinId}>
          <View style={styles.between}>
            <Text style={styles.h2}>{r.leg.symbol}</Text>
            <Text
              style={{
                fontWeight: '700',
                color:
                  r.state === 'confirmed'
                    ? colors.success
                    : r.state === 'failed' || r.state === 'not_sent'
                      ? colors.danger
                      : colors.muted,
              }}
            >
              {r.state === 'confirmed'
                ? '✓ Confirmed'
                : r.state === 'failed'
                  ? '✗ Failed'
                  : r.state === 'not_sent'
                    ? '✗ Not sent'
                    : '… Pending'}
            </Text>
          </View>
          {r.state === 'not_sent' ? <Text style={{ color: colors.danger }}>{r.reason}</Text> : null}
          {'error' in r && r.error ? <Text style={{ color: colors.danger }}>{r.error}</Text> : null}
          {'signature' in r ? (
            <Pressable onPress={() => Linking.openURL(solscanTx(r.signature))} accessibilityRole="link">
              <Text style={{ color: colors.primary, fontWeight: '600' }}>View on Solscan ›</Text>
            </Pressable>
          ) : null}
        </Card>
      ))}
      <Pressable onPress={() => Linking.openURL(solscanAccount(build.userPublicKey))} accessibilityRole="link">
        <Text style={{ color: colors.primary }}>Your wallet on Solscan ›</Text>
      </Pressable>
    </>
  )
}
