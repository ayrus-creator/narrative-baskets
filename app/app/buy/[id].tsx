import { Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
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
  sameDeal,
  settled,
  solscanAccount,
  solscanTx,
  usd,
} from '@/lib/format'
import { describeMwaError, WalletTimeoutError } from '@/lib/mwa'

const POLL_MS = 2_500
const POLL_FOR_MS = 90_000
/** After a wallet timeout: look for the swaps on-chain until their blockhash expires, at most this long. */
const SEARCH_FOR_MS = 180_000

type Phase =
  | { kind: 'form' }
  | { kind: 'building' }
  | { kind: 'preview'; build: SwapBuild; refreshed?: boolean }
  /** Rebuilding right before the wallet opens, for the freshest blockhash and prices. */
  | { kind: 'refreshing'; build: SwapBuild }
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
      /** The wallet timed out: still looking on-chain for the swaps it may have sent anyway. */
      searching?: boolean
      timedOut?: boolean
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

  async function confirm(previewed: SwapBuild) {
    setError(null)
    // Rebuild immediately before opening the wallet: the server compiles every swap with the freshest
    // "confirmed" blockhash, so the wallet gets the longest possible time (slow phones need ~1 min).
    setPhase({ kind: 'refreshing', build: previewed })
    const b = await build()
    if (!b) {
      setPhase({ kind: 'preview', build: previewed })
      return
    }
    if (!sameDeal(previewed, b)) {
      setPhase({ kind: 'preview', build: b, refreshed: true })
      return
    }
    setPhase({ kind: 'signing', build: b })
    try {
      // ONE Mobile Wallet Adapter session for every swap (batched to the wallet's limit inside it).
      const outcomes = await wallet.signAndSendSerialized(b.transactions.map(base64ToBytes))
      const signatures = outcomes.map((o) => o.signature ?? '')
      const sendErrors = outcomes.map((o) => o.error)
      setPhase({ kind: 'sent', build: b, signatures, sendErrors, statuses: [], done: false, sentAt: Date.now() })
    } catch (e) {
      if (e instanceof WalletTimeoutError) {
        // The wallet may still send them: never ask again, find them on-chain instead.
        setPhase({
          kind: 'sent',
          build: b,
          signatures: e.outcomes.map((o) => o.signature ?? ''),
          sendErrors: e.outcomes.map((o) => o.error),
          statuses: [],
          done: false,
          sentAt: Date.now(),
          searching: true,
          timedOut: true,
        })
        return
      }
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

        {phase.kind === 'preview' || phase.kind === 'refreshing' || phase.kind === 'signing' ? (
          <Preview
            build={phase.build}
            refreshed={phase.kind === 'preview' && phase.refreshed}
            busy={phase.kind === 'preview' ? null : phase.kind}
            walletName={wallet.walletName}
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
  busy,
  walletName,
  onConfirm,
  onCancel,
}: {
  build: SwapBuild
  refreshed?: boolean
  busy: 'refreshing' | 'signing' | null
  walletName?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = build.totals
  return (
    <>
      {refreshed ? (
        <Banner kind="info">
          Prices moved since your preview, so here is a fresh quote. Check the numbers and confirm again.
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
      {busy === 'signing' ? (
        <Banner kind="info">
          {walletName ?? 'Your wallet'} is checking your swaps. This can take up to a minute on some phones: keep it
          open, and approve when it asks.
        </Banner>
      ) : null}
      <Button
        title={
          busy === 'refreshing'
            ? 'Getting a fresh quote…'
            : busy === 'signing'
              ? `Waiting for ${walletName ?? 'your wallet'}…`
              : `Confirm and sign ${t.readyLegs} swaps`
        }
        onPress={onConfirm}
        loading={!!busy}
      />
      <Button title="Back" variant="secondary" onPress={onCancel} disabled={!!busy} />
    </>
  )
}

function Results({ phase, setPhase }: { phase: Extract<Phase, { kind: 'sent' }>; setPhase: (p: Phase) => void }) {
  const wallet = useWallet()
  const { build, signatures, sendErrors, statuses } = phase
  const results = legResults(build.legs, signatures, statuses, sendErrors, phase.searching)
  const allSettled = results.every(settled)
  const lookupCache = useRef(new Map<string, Uint8Array | null>())

  useEffect(() => {
    if (phase.done) return
    let running = false
    const timer = setInterval(async () => {
      if (running) return
      running = true
      try {
        let sigs = signatures
        let errors = sendErrors
        let searching = !!phase.searching
        if (searching) {
          const missing = sigs.map((s, i) => (!s && !errors[i] ? i : -1)).filter((i) => i >= 0)
          // Read the height first: anything not found after it passed lastValidBlockHeight never landed.
          const height = await wallet.blockHeight()
          const found = await wallet.findSent(
            missing.map((i) => base64ToBytes(build.transactions[i]!)),
            lookupCache.current,
          )
          sigs = sigs.map((s, i) => (missing.includes(i) ? (found[missing.indexOf(i)] ?? '') : s))
          const still = missing.filter((i) => !sigs[i])
          const expired =
            (build.lastValidBlockHeight != null && height > build.lastValidBlockHeight) ||
            Date.now() - phase.sentAt > SEARCH_FOR_MS
          if (still.length === 0) searching = false
          else if (expired) {
            errors = errors.map((e, i) => (still.includes(i) ? "your wallet didn't send it before it expired" : e))
            searching = false
          }
        }
        const sent = sigs.filter(Boolean)
        const r = sent.length ? await api.swapStatus(sent) : { statuses: [] }
        const next = legResults(build.legs, sigs, r.statuses, errors, searching)
        const limit = phase.timedOut ? SEARCH_FOR_MS + POLL_FOR_MS : POLL_FOR_MS
        const done = !searching && (next.every(settled) || Date.now() - phase.sentAt > limit)
        setPhase({ ...phase, signatures: sigs, sendErrors: errors, searching, statuses: r.statuses, done })
      } catch {
        // Keep polling; a transient error shouldn't end tracking.
      } finally {
        running = false
      }
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [phase, signatures, sendErrors, build, setPhase, wallet])

  const ok = results.filter((r) => r.state === 'confirmed').length
  const failed = results.filter((r) => r.state === 'failed' || r.state === 'not_sent').length

  return (
    <>
      {phase.searching ? (
        <Banner kind="warn">
          Your wallet took longer than 90 seconds to answer, so the app stopped waiting. It may still send the swaps:
          looking for them on-chain…
        </Banner>
      ) : null}
      {allSettled ? (
        failed ? (
          <Banner kind="danger">
            {ok} of {results.length} swaps confirmed, {failed} failed. See below.
          </Banner>
        ) : (
          <Banner kind="success">All {ok} swaps confirmed.</Banner>
        )
      ) : phase.searching ? null : phase.done ? (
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
                    : r.state === 'searching'
                      ? '… Looking on-chain'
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
