import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, Text } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { OrbitLaunch } from '@/components/celebrate'
import { DemoBanner, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { useDemoBook } from '@/components/guardian'
import { Button, Card, Loading, Muted, PnL, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { useWallet } from '@/components/wallet-provider'
import { api, ApiError, CashOut, SwapStatus } from '@/lib/api'
import { demoBuyError } from '@/lib/demo'
import type { PlainError } from '@/lib/errors'
import { amount, base64ToBytes, solscanTx, usd, usdcAmount } from '@/lib/format'
import { useSettings } from '@/components/settings-provider'
import { fonts } from '@/components/theme'
import { WalletTimeoutError } from '@/lib/mwa'
import { EARLIER, Leaving, markLeft, openPurchases, Purchase, untracked, updatePurchases } from '@/lib/purchases'
import { useHoldRings } from '@/lib/ring-pause'
import { useScrollPause } from '@/lib/scroll-activity'

const POLL_MS = 2_000
const POLL_FOR_MS = 90_000

type Moon = { symbol: string }
type Phase =
  | { kind: 'idle' }
  | { kind: 'quoting' }
  | { kind: 'preview'; build: CashOut }
  | { kind: 'signing'; build: CashOut }
  /** Sent (or, without a signature, being looked for on-chain after the app came back from the wallet). */
  | {
      kind: 'sent'
      signature?: string
      usdcOut: number
      moons: Moon[]
      status: SwapStatus | null
      sentAt: number
      gaveUp?: boolean
    }

const isNothingToSell = (e: unknown) => e instanceof ApiError && e.body?.code === 'nothing_to_sell'

/**
 * Leave orbit (Demo mode): ONE devnet transaction selling an orbit's demo coins back for demo USDC at live
 * Jupiter mainnet prices. The wallet gives up the coins, the demo treasury pays the USDC and every fee.
 *
 * The leave is written into the book (`leaving`) before the wallet opens, so if the round trip to the wallet
 * loses this screen, BookKeeper still confirms it by signature and closes the orbit.
 */
export default function CashOutScreen() {
  const scrollPause = useScrollPause()
  // The space background holds still for the whole buy / confirm / success (or cash-out) flow.
  useHoldRings()
  const { id } = useLocalSearchParams<{ id: string }>()
  const wallet = useWallet()
  const owner = wallet.account?.address
  const queryClient = useQueryClient()
  const { purchases, portfolio } = useDemoBook()
  useSettings() // re-render when the currency or "hide amounts" changes
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [error, setError] = useState<PlainError | null>(null)

  const purchase = purchases.data?.find((p) => p.id === id)
  const left = purchase?.cashedOut
  const open = useMemo(() => openPurchases(purchases.data ?? []), [purchases.data])
  const coins = (() => {
    if (id === EARLIER) {
      return untracked(portfolio.data?.holdings ?? [], open).map((h) => ({
        mainnetMint: h.mainnetMint,
        amountRaw: h.amountRaw,
      }))
    }
    if (!purchase || purchase.cashedOut) return []
    return purchase.coins.map((c) => ({ mainnetMint: c.mainnetMint, amountRaw: c.amountRaw }))
  })()
  const title = id === EARLIER ? 'Earlier coins' : (purchase?.categoryName ?? 'Orbit')
  // The theme's factsheet (usually cached): real logos for the coins flying out.
  const categoryId = purchase?.categoryId
  const basket = useQuery({
    queryKey: ['basket', categoryId],
    queryFn: () => api.basket(categoryId!),
    enabled: !!categoryId,
  })
  const logo = (symbol: string) => basket.data?.tokens.find((t) => t.symbol === symbol)?.image ?? null

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['demo-purchases'] })
    void queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
  }
  const book = (change: (list: Purchase[]) => Purchase[]) =>
    owner && id !== EARLIER
      ? updatePurchases(AsyncStorage, owner, change)
          .then(refresh)
          .catch(() => undefined)
      : Promise.resolve(refresh())

  async function quote() {
    if (!owner || coins.length === 0) return
    setError(null)
    setPhase({ kind: 'quoting' })
    try {
      setPhase({ kind: 'preview', build: await api.demoCashOut({ userPublicKey: owner, coins }) })
    } catch (e) {
      if (isNothingToSell(e)) {
        // The coins are gone: this orbit was already left (the book just hadn't caught up). Not an error.
        await book((list) => markLeft(list, id, { at: new Date().toISOString(), usdcOut: null, auto: true }))
        setPhase({ kind: 'idle' })
        return
      }
      setError(demoBuyError(e))
      setPhase({ kind: 'idle' })
    }
  }

  // Came back to a leave already in flight (the wallet round trip lost the screen): pick it up.
  const leaving = purchase?.leaving
  useEffect(() => {
    if (!leaving || left || phase.kind !== 'idle') return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhase({
      kind: 'sent',
      signature: leaving.signature,
      usdcOut: leaving.usdcOut,
      moons: purchase?.coins ?? [],
      status: null,
      sentAt: Date.parse(leaving.at),
    })
  }, [leaving, left, phase.kind, purchase])

  // Quote as soon as the coins are known (not when the orbit is already left or a leave is in flight).
  const ready = !!owner && coins.length > 0 && !leaving
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ready && phase.kind === 'idle' && !error) void quote()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  async function cashOut(previewed: CashOut) {
    if (!owner) return
    setError(null)
    setPhase({ kind: 'signing', build: previewed })
    let build = previewed
    let recorded = false
    try {
      // Rebuilt now: fresh quotes and a fresh devnet blockhash the treasury has signed.
      build = await api.demoCashOut({ userPublicKey: owner, coins })
      setPhase({ kind: 'signing', build })
      const record: Leaving = {
        at: new Date().toISOString(),
        transaction: build.transaction,
        lastValidBlockHeight: build.lastValidBlockHeight,
        usdcOut: build.usdcOut,
      }
      if (id !== EARLIER) {
        await updatePurchases(AsyncStorage, owner, (list) =>
          list.map((p) => (p.id === id ? { ...p, leaving: record } : p)),
        )
        recorded = true
      }
      const r = await wallet.signAndSendSerialized([base64ToBytes(build.transaction)], {
        title: `Leave the ${title} orbit?`,
        pay: build.legs.map((l) => `${amount(l.amount)} ${l.symbol}`).join(', '),
        get: [`${build.usdcOut.toFixed(2)} demo USDC`],
      })
      const signature = r.outcomes[0]?.signature
      if (!signature) throw new Error(r.outcomes[0]?.error ?? 'The wallet sent nothing')
      await book((list) =>
        list.map((p) => (p.id === id && p.leaving ? { ...p, leaving: { ...p.leaving, signature } } : p)),
      )
      setPhase({
        kind: 'sent',
        signature,
        usdcOut: build.usdcOut,
        moons: build.legs,
        status: null,
        sentAt: Date.now(),
      })
    } catch (e) {
      if (e instanceof WalletTimeoutError && recorded) {
        // It may still have been sent: BookKeeper looks for it on-chain; this screen follows along.
        setPhase({ kind: 'sent', usdcOut: build.usdcOut, moons: build.legs, status: null, sentAt: Date.now() })
        return
      }
      // Turned down (or never sent): back in orbit.
      if (recorded)
        await book((list) => list.map((p) => (p.id === id && !p.cashedOut ? { ...p, leaving: undefined } : p)))
      setError(demoBuyError(e))
      setPhase({ kind: 'preview', build })
    }
  }

  const sent = phase.kind === 'sent' ? phase : null
  // Follow the leave: by signature here; BookKeeper (always mounted) also finds an unsigned one on-chain and
  // writes the result into the book, which this screen reads.
  const sig = sent?.signature ?? leaving?.signature
  useEffect(() => {
    if (!sent || sent.gaveUp || sent.status?.state === 'confirmed' || sent.status?.state === 'failed') return
    const timer = setTimeout(async () => {
      try {
        const status = sig ? ((await api.demoStatus([sig])).statuses[0] ?? null) : null
        const gaveUp = Date.now() - sent.sentAt > POLL_FOR_MS && status?.state !== 'confirmed'
        setPhase({ ...sent, signature: sig, status, gaveUp })
        if (status?.state === 'confirmed' && owner) {
          await book((list) =>
            markLeft(list, id, { at: new Date().toISOString(), signature: sig, usdcOut: sent.usdcOut }),
          )
        } else if (status?.state === 'failed') {
          await book((list) => list.map((p) => (p.id === id && !p.cashedOut ? { ...p, leaving: undefined } : p)))
        }
      } catch {
        setPhase({ ...sent })
      }
    }, POLL_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent, sig, owner, id])

  // Confirmed here, or closed by the book (BookKeeper found it, or the balances show the coins gone).
  const confirmed = sent?.status?.state === 'confirmed' || (!!sent && !!left)
  const failed = sent?.status?.state === 'failed'
  const returned = sent?.usdcOut ?? left?.usdcOut ?? null

  return (
    <>
      <Stack.Screen options={{ title: `Leave orbit: ${title}` }} />
      <ScrollView {...scrollPause} style={styles.screen} contentContainerStyle={styles.content}>
        <DemoBanner />
        {!owner ? (
          <Card>
            <Text style={styles.body}>Connect your wallet to leave orbit.</Text>
            <WalletButton />
            <TryInstantly />
          </Card>
        ) : purchases.isPending || portfolio.isPending ? (
          <Loading text="Loading your orbit…" />
        ) : left && !sent ? (
          <Card>
            <Text style={styles.h2}>You’ve already left this orbit</Text>
            <Text style={styles.body}>
              {left.usdcOut != null
                ? `It returned ${usdcAmount(left.usdcOut)} demo USDC (you paid ${usd(purchase!.paidUsd)}).`
                : `Your wallet no longer holds its coins, so it's in Past orbits now (you paid ${usd(purchase!.paidUsd)}).`}
            </Text>
            <Button title="Back to My orbits" onPress={() => router.replace('/baskets')} />
          </Card>
        ) : coins.length === 0 && !sent ? (
          <Card>
            <Text style={styles.body}>There are no moons here to take out.</Text>
            <Button title="Back to My orbits" variant="secondary" onPress={() => router.replace('/baskets')} />
          </Card>
        ) : null}

        {error ? <ErrorBox error={error} /> : null}
        {error && phase.kind === 'idle' && coins.length > 0 ? (
          <Button title="Try again" onPress={() => void quote()} />
        ) : null}
        {phase.kind === 'quoting' ? <Loading text="Getting live prices…" /> : null}

        {phase.kind === 'preview' || phase.kind === 'signing' ? (
          <>
            <SectionTitle>You sell</SectionTitle>
            {phase.build.legs.map((l) => (
              <Card key={l.devnetMint}>
                <Text style={styles.h2}>
                  {amount(l.amount)} {l.symbol}
                </Text>
                <Text style={styles.body}>for {usdcAmount(l.usdOut)} demo USDC</Text>
                <Muted>
                  {l.usdSource === 'jupiter' ? 'Live Jupiter mainnet price' : 'CoinGecko price (no live quote now)'}
                </Muted>
              </Card>
            ))}
            <Card>
              <Text style={styles.body}>
                You get <Text style={{ fontFamily: fonts.bodyBold }}>{usdcAmount(phase.build.usdcOut)} demo USDC</Text>
                {purchase ? (
                  <>
                    {' '}
                    (you paid {usd(purchase.paidUsd)}:{' '}
                    <PnL
                      usd={phase.build.usdcOut - purchase.paidUsd}
                      pct={(phase.build.usdcOut - purchase.paidUsd) / purchase.paidUsd}
                    />
                    )
                  </>
                ) : null}
                .
              </Text>
              <Muted>The demo treasury pays every network fee. Prices can move a little before you approve.</Muted>
              <CoinGeckoAttribution />
              {phase.build.warnings.map((w) => (
                <Text key={w} style={{ color: colors.warn }}>
                  {w}
                </Text>
              ))}
            </Card>
            <Button
              title={
                phase.kind === 'signing' ? 'Approve in your wallet…' : `Leave orbit for ${usd(phase.build.usdcOut)}`
              }
              onPress={() => void cashOut(phase.build)}
              loading={phase.kind === 'signing'}
            />
            {phase.kind === 'preview' ? (
              <Button title="Refresh prices" variant="secondary" onPress={() => void quote()} />
            ) : null}
          </>
        ) : null}

        {sent ? (
          <>
            <Card>
              <Text style={styles.h2}>
                {confirmed
                  ? 'You left orbit (devnet)'
                  : failed
                    ? "Leaving orbit didn't go through"
                    : !sent.signature
                      ? 'Checking whether your wallet sent it…'
                      : sent.gaveUp
                        ? 'Not confirmed yet'
                        : 'Confirming on devnet…'}
              </Text>
              {confirmed ? (
                <>
                  <OrbitLaunch
                    direction="out"
                    id={categoryId ?? 'earlier'}
                    name={title}
                    heat={basket.data?.heat.label}
                    moons={sent.moons.map((m) => ({ symbol: m.symbol, image: logo(m.symbol) }))}
                    label={returned != null ? `Left orbit: ${usdcAmount(returned)} demo USDC` : 'Left orbit'}
                  />
                  {returned != null ? (
                    <Text style={styles.body}>{usdcAmount(returned)} demo USDC is back in your wallet.</Text>
                  ) : null}
                </>
              ) : null}
              {failed ? (
                <ErrorBox
                  error={{
                    text: 'The network turned this down, so your coins stayed in your wallet. Try again.',
                    detail: JSON.stringify(sent.status?.err),
                  }}
                />
              ) : null}
              {sent.gaveUp && !confirmed ? (
                <Muted>It can take a little longer on devnet: My orbits updates by itself once it lands.</Muted>
              ) : null}
              {sent.signature ? (
                <Pressable onPress={() => Linking.openURL(solscanTx(sent.signature!, true))} accessibilityRole="link">
                  <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>View on Solscan (devnet) ›</Text>
                </Pressable>
              ) : null}
            </Card>
            <Button title="Back to My orbits" onPress={() => router.replace('/baskets')} />
          </>
        ) : null}
      </ScrollView>
    </>
  )
}
