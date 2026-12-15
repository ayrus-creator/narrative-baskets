import { Stack, useLocalSearchParams } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { useWallet } from '@/components/wallet-provider'
import { OrbitCapture, OrbitLaunch, launchLabel, orbitLabel } from '@/components/celebrate'
import { Banner, Button, Card, Label, Muted, SectionTitle, Segmented, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { api, SOL_MINT, SwapBuild, SwapStatus, USDC_MINT } from '@/lib/api'
import {
  amount,
  base64ToBytes,
  bytesToBase64,
  costPct,
  legResults,
  parseAmount,
  sameDeal,
  settled,
  solscanAccount,
  rejectionReasons,
  solscanTx,
  usd,
} from '@/lib/format'
import { WalletTimeoutError } from '@/lib/mwa'
import { plainError, walletError, type PlainError } from '@/lib/errors'
import { ErrorBox } from '@/components/error-box'
import { fonts } from '@/components/theme'
import { BuyModePref, buyPerCoin, CoinStep, isExpiry, loadBuyMode, saveBuyMode } from '@/lib/per-coin'
import { useHoldRings } from '@/lib/ring-pause'
import { useScrollPause } from '@/lib/scroll-activity'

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
  /** Per-coin mode: one wallet request per coin. */
  | { kind: 'buying'; build: SwapBuild; steps: CoinStep[] }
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
  const scrollPause = useScrollPause()
  // The space background holds still for the whole buy / confirm / success (or cash-out) flow.
  useHoldRings()
  const { id } = useLocalSearchParams<{ id: string }>()
  const wallet = useWallet()
  const [asset, setAsset] = useState<'USDC' | 'SOL'>('USDC')
  const [text, setText] = useState('5')
  const [phase, setPhase] = useState<Phase>({ kind: 'form' })
  const [error, setError] = useState<PlainError | null>(null)
  const [mode, setMode] = useState<BuyModePref>({ perCoin: false })
  /** Set when the app turned per-coin mode on by itself, to explain why. */
  const [autoSwitched, setAutoSwitched] = useState(false)
  /** The coins being bought: all of the basket, or the missing ones of a retry. */
  const selection = useRef<string[] | undefined>(undefined)
  const parsed = parseAmount(text)

  useEffect(() => {
    loadBuyMode(AsyncStorage).then(setMode)
  }, [])

  function changeMode(next: BuyModePref) {
    setMode(next)
    saveBuyMode(AsyncStorage, next).catch(() => undefined)
  }

  /** This phone's wallet was too slow for one approval of the whole basket: approve each coin from now on. */
  function slowWallet() {
    if (mode.perCoin) return
    changeMode({ ...mode, perCoin: true, auto: true })
    setAutoSwitched(true)
  }

  async function build(): Promise<SwapBuild | null> {
    if (!wallet.account || !parsed.ok) return null
    setError(null)
    try {
      return await api.buildSwap({
        userPublicKey: wallet.account.address,
        inputMint: asset === 'USDC' ? USDC_MINT : SOL_MINT,
        amountUsd: parsed.value,
        categoryId: id,
        ...(selection.current ? { coinIds: selection.current } : {}),
        ...(mode.simpleRoutes ? { simpleRoutes: true } : {}),
      })
    } catch (e) {
      setError(plainError(e))
      return null
    }
  }

  async function preview(coinIds?: string[]) {
    selection.current = coinIds
    setPhase({ kind: 'building' })
    const b = await build()
    setPhase(b ? { kind: 'preview', build: b } : { kind: 'form' })
  }

  /** Per-coin mode: each coin rebuilt fresh right before its own wallet request. */
  async function confirmPerCoin(previewed: SwapBuild) {
    setError(null)
    setPhase({ kind: 'buying', build: previewed, steps: [] })
    const r = await buyPerCoin(previewed, {
      build: (coinIds) =>
        api.buildSwap({
          userPublicKey: previewed.userPublicKey,
          inputMint: previewed.input.mint,
          amountUsd: previewed.input.amountUsd,
          categoryId: previewed.categoryId,
          coinIds,
          ...(mode.simpleRoutes ? { simpleRoutes: true } : {}),
        }),
      signAndSend: wallet.signAndSendSerialized,
      onStep: (steps) => setPhase({ kind: 'buying', build: previewed, steps }),
    })
    setPhase({
      kind: 'sent',
      build: r.build,
      signatures: r.signatures,
      sendErrors: r.sendErrors,
      statuses: [],
      done: false,
      sentAt: Date.now(),
      searching: r.timedOut,
      timedOut: r.timedOut,
    })
  }

  async function confirm(previewed: SwapBuild) {
    if (mode.perCoin) return confirmPerCoin(previewed)
    setError(null)
    // Rebuild immediately before opening the wallet: the server compiles every swap with the freshest
    // "confirmed" blockhash and fresh prices (the app writes an even fresher blockhash in inside the wallet session).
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
      const r = await wallet.signAndSendSerialized(b.transactions.map(base64ToBytes))
      const signatures = r.outcomes.map((o) => o.signature ?? '')
      const sendErrors = r.outcomes.map((o) => o.error)
      setPhase({
        kind: 'sent',
        build: asSigned(b, r.transactions, r.lastValidBlockHeight),
        signatures,
        sendErrors,
        statuses: [],
        done: false,
        sentAt: Date.now(),
      })
    } catch (e) {
      if (e instanceof WalletTimeoutError) {
        // The wallet may still send them: never ask again, find them on-chain instead.
        slowWallet()
        setPhase({
          kind: 'sent',
          // Look on-chain for the transactions exactly as the wallet got them (fresh blockhash).
          build: asSigned(b, e.transactions, e.lastValidBlockHeight),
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
      const w = walletError(e)
      setError({ ...w, text: `${w.text} If some coins were bought, they show in your wallet's activity.` })
      setPhase({ kind: 'preview', build: b })
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Launch into orbit' }} />
      <ScrollView
        {...scrollPause}
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Banner kind="danger">Real money, use small amounts. Swaps run on Solana mainnet and can’t be undone.</Banner>

        <View style={styles.between}>
          <Muted>Wallet</Muted>
          <WalletButton />
        </View>

        {error ? <ErrorBox error={error} /> : null}
        {autoSwitched ? (
          <Banner kind="info">
            Your wallet was too slow to approve the whole orbit at once on this phone, so from now on you approve each
            coin separately. You can turn this off on the preview.
          </Banner>
        ) : null}

        {phase.kind === 'form' || phase.kind === 'building' ? (
          <AmountForm
            asset={asset}
            setAsset={setAsset}
            text={text}
            setText={setText}
            error={parsed.ok ? null : parsed.error}
            canSubmit={!!wallet.account && parsed.ok}
            busy={phase.kind === 'building'}
            onSubmit={() => preview()}
            connected={!!wallet.account}
          />
        ) : null}

        {phase.kind === 'preview' || phase.kind === 'refreshing' || phase.kind === 'signing' ? (
          <Preview
            build={phase.build}
            refreshed={phase.kind === 'preview' && phase.refreshed}
            busy={phase.kind === 'preview' ? null : phase.kind}
            walletName={wallet.walletName}
            perCoin={mode.perCoin}
            onPerCoin={(perCoin) => changeMode({ ...mode, perCoin, auto: false })}
            simpleRoutes={!!mode.simpleRoutes}
            onConfirm={() => confirm(phase.build)}
            onCancel={() => setPhase({ kind: 'form' })}
          />
        ) : null}

        {phase.kind === 'buying' ? (
          <BuyingProgress build={phase.build} steps={phase.steps} walletName={wallet.walletName} />
        ) : null}

        {phase.kind === 'sent' ? (
          <Results
            phase={phase}
            setPhase={setPhase}
            onSlowWallet={slowWallet}
            onRetry={(coinIds) => preview(coinIds)}
          />
        ) : null}
      </ScrollView>
    </>
  )
}

/** The build with its transactions as given to the wallet (fresh blockhash written in) and their expiry. */
function asSigned(b: SwapBuild, transactions: Uint8Array[], lastValidBlockHeight?: number): SwapBuild {
  if (transactions.length !== b.transactions.length) return b
  return {
    ...b,
    transactions: transactions.map(bytesToBase64),
    lastValidBlockHeight: lastValidBlockHeight ?? b.lastValidBlockHeight,
  }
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
      <Segmented
        options={[
          { value: 'USDC', label: 'USDC' },
          { value: 'SOL', label: 'SOL' },
        ]}
        value={p.asset}
        onChange={p.setAsset}
      />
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
  perCoin,
  onPerCoin,
  simpleRoutes,
  onConfirm,
  onCancel,
}: {
  build: SwapBuild
  refreshed?: boolean
  busy: 'refreshing' | 'signing' | null
  walletName?: string
  perCoin: boolean
  onPerCoin: (perCoin: boolean) => void
  simpleRoutes: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = build.totals
  const basket = useQuery({ queryKey: ['basket', build.categoryId], queryFn: () => api.basket(build.categoryId) })
  const left = basket.data?.rejected ?? []
  return (
    <>
      <Card>
        <Label>{orbitLabel(basket.data?.category.name, build.legs.length)}</Label>
        <OrbitCapture
          id={build.categoryId}
          name={basket.data?.category.name ?? ''}
          heat={basket.data?.heat.label}
          moons={build.legs.map((l) => ({
            symbol: l.symbol,
            image: basket.data?.tokens.find((x) => x.coinId === l.coinId)?.image ?? null,
            caption: `${Math.round(l.weight * 100)}%`,
          }))}
          rejected={left.map((r) => ({
            symbol: r.symbol,
            image: r.image,
            reason: rejectionReasons(r)[0] ?? 'Failed a safety check',
          }))}
        />
      </Card>
      {refreshed ? (
        <Banner kind="info">
          Prices moved since your preview, so here is a fresh quote. Check the numbers and confirm again.
        </Banner>
      ) : null}
      {simpleRoutes ? (
        <Banner kind="info">
          Simple routes are on (Wallet test screen): legacy transactions without lookup tables. Prices can be a little
          worse.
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
          {perCoin
            ? `${t.readyLegs} swaps, one wallet approval per coin`
            : `${t.readyLegs} swaps, signed together in one wallet request`}
          {t.failedLegs ? ` · ${t.failedLegs} coin(s) couldn't hold orbit` : ''}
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
      <CoinGeckoAttribution />
      <View style={styles.between}>
        <Text style={[styles.body, { flex: 1 }]}>Approve each coin separately (for slower phones)</Text>
        <Switch
          value={perCoin}
          onValueChange={onPerCoin}
          disabled={!!busy}
          accessibilityLabel="Approve each coin separately (for slower phones)"
        />
      </View>
      {busy === 'signing' ? (
        <Banner kind="info">
          {walletName ?? 'Your wallet'} is checking your swaps. Approve them as soon as they show: Solana swaps expire
          about 30 seconds after the wallet gets them.
        </Banner>
      ) : null}
      <Button
        title={
          busy === 'refreshing'
            ? 'Getting a fresh quote…'
            : busy === 'signing'
              ? `Waiting for ${walletName ?? 'your wallet'}…`
              : perCoin
                ? `Launch ${t.readyLegs} moons, one approval each`
                : `Confirm and sign ${t.readyLegs} swaps`
        }
        onPress={onConfirm}
        loading={!!busy}
      />
      <Button title="Back" variant="secondary" onPress={onCancel} disabled={!!busy} />
    </>
  )
}

function BuyingProgress({ build, steps, walletName }: { build: SwapBuild; steps: CoinStep[]; walletName?: string }) {
  const n = build.legs.filter((l) => l.status === 'ready').length
  const current = steps.findIndex((s) => s.state === 'building' || s.state === 'signing')
  const step = steps[current]
  const icon: Record<CoinStep['state'], string> = {
    waiting: '○',
    building: '…',
    signing: '…',
    sent: '✓',
    failed: '✗',
    timeout: '✗',
    skipped: '–',
  }
  return (
    <>
      <Banner kind="info">
        {step ? `Launching ${current + 1} of ${n}: ${step.symbol}…` : `Launching ${n} moons…`}
        {step?.state === 'signing'
          ? ` ${walletName ?? 'Your wallet'} is checking the swap. Approve it as soon as it shows: it expires about 30 seconds after the wallet gets it.`
          : ''}
      </Banner>
      {steps.map((s) => (
        <Card key={s.coinId}>
          <View style={styles.between}>
            <Text style={styles.h2}>{s.symbol}</Text>
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                color:
                  s.state === 'sent'
                    ? colors.success
                    : s.state === 'failed' || s.state === 'timeout'
                      ? colors.danger
                      : colors.muted,
              }}
            >
              {icon[s.state]}{' '}
              {s.state === 'building' ? 'Getting a fresh quote' : s.state === 'signing' ? 'In your wallet' : ''}
            </Text>
          </View>
          {s.error ? <Muted>{s.error}</Muted> : null}
        </Card>
      ))}
    </>
  )
}

function Results({
  phase,
  setPhase,
  onSlowWallet,
  onRetry,
}: {
  phase: Extract<Phase, { kind: 'sent' }>
  setPhase: (p: Phase) => void
  onSlowWallet: () => void
  onRetry: (coinIds: string[]) => void
}) {
  const wallet = useWallet()
  const { build, signatures, sendErrors, statuses } = phase
  const results = legResults(build.legs, signatures, statuses, sendErrors, phase.searching)
  const allSettled = results.every(settled)
  const lookupCache = useRef(new Map<string, Uint8Array | null>())
  const missing = results.filter((r) => r.state === 'not_sent' || r.state === 'failed').map((r) => r.leg.coinId)
  const finished = !phase.searching && (phase.done || allSettled)

  // A swap that expired before landing means the wallet was too slow on this phone.
  useEffect(() => {
    if (sendErrors.some(isExpiry)) onSlowWallet()
  }, [sendErrors, onSlowWallet])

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

  // The factsheet's query (cached): the theme's name and coin logos for the celebration.
  const basket = useQuery({ queryKey: ['basket', build.categoryId], queryFn: () => api.basket(build.categoryId) })
  const logo = (coinId: string) => basket.data?.tokens.find((t) => t.coinId === coinId)?.image ?? null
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
          <>
            <Banner kind="success">All {ok} swaps confirmed.</Banner>
            <OrbitLaunch
              id={build.categoryId}
              name={basket.data?.category.name ?? ''}
              heat={basket.data?.heat.label}
              moons={results.map((r) => ({ symbol: r.leg.symbol, image: logo(r.leg.coinId) }))}
              label={launchLabel(basket.data?.category.name, ok)}
            />
          </>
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
                fontFamily: fonts.bodyBold,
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
              <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>View on Solscan ›</Text>
            </Pressable>
          ) : null}
        </Card>
      ))}
      {finished && missing.length ? (
        <Button
          title={`Retry ${missing.length} missing coin${missing.length === 1 ? '' : 's'}`}
          onPress={() => onRetry(missing)}
        />
      ) : null}
      <Pressable onPress={() => Linking.openURL(solscanAccount(build.userPublicKey))} accessibilityRole="link">
        <Text style={{ color: colors.primary }}>Your wallet on Solscan ›</Text>
      </Pressable>
    </>
  )
}
