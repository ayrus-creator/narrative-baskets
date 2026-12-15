import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, Text } from 'react-native'
import { OrbitLaunch } from '@/components/celebrate'
import { DemoBanner, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { useDemoBook } from '@/components/guardian'
import { Button, Card, Loading, Muted, PnL, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { useWallet } from '@/components/wallet-provider'
import { api, CashOut, SwapStatus } from '@/lib/api'
import { demoBuyError } from '@/lib/demo'
import type { PlainError } from '@/lib/errors'
import { amount, base64ToBytes, solscanTx, usd, usdcAmount } from '@/lib/format'
import { useSettings } from '@/components/settings-provider'
import { fonts } from '@/components/theme'
import { WalletTimeoutError } from '@/lib/mwa'
import { EARLIER, untracked, updatePurchases } from '@/lib/purchases'
import { useHoldRings } from '@/lib/ring-pause'
import { useScrollPause } from '@/lib/scroll-activity'

const POLL_MS = 2_000
const POLL_FOR_MS = 90_000

type Phase =
  | { kind: 'idle' }
  | { kind: 'quoting' }
  | { kind: 'preview'; build: CashOut }
  | { kind: 'signing'; build: CashOut }
  | { kind: 'sent'; build: CashOut; signature: string; status: SwapStatus | null; sentAt: number; gaveUp?: boolean }

/**
 * Cash out (Demo mode): ONE devnet transaction selling a basket's demo coins back for demo USDC at live
 * Jupiter mainnet prices. The wallet gives up the coins, the demo treasury pays the USDC and every fee.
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
  const open = useMemo(() => (purchases.data ?? []).filter((p) => !p.cashedOut), [purchases.data])
  const coins = useMemo(() => {
    if (id === EARLIER) {
      return untracked(portfolio.data?.holdings ?? [], open).map((h) => ({
        mainnetMint: h.mainnetMint,
        amountRaw: h.amountRaw,
      }))
    }
    return purchase?.coins.map((c) => ({ mainnetMint: c.mainnetMint, amountRaw: c.amountRaw })) ?? []
  }, [id, purchase, open, portfolio.data])
  const title = id === EARLIER ? 'Earlier coins' : (purchase?.categoryName ?? 'Orbit')
  // The theme's factsheet (usually cached): real logos for the coins flying out.
  const categoryId = purchase?.categoryId
  const basket = useQuery({
    queryKey: ['basket', categoryId],
    queryFn: () => api.basket(categoryId!),
    enabled: !!categoryId,
  })
  const logo = (symbol: string) => basket.data?.tokens.find((t) => t.symbol === symbol)?.image ?? null

  async function quote() {
    if (!owner || coins.length === 0) return
    setError(null)
    setPhase({ kind: 'quoting' })
    try {
      setPhase({ kind: 'preview', build: await api.demoCashOut({ userPublicKey: owner, coins }) })
    } catch (e) {
      setError(demoBuyError(e))
      setPhase({ kind: 'idle' })
    }
  }

  // Quote as soon as the coins are known.
  const ready = !!owner && coins.length > 0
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
    try {
      // Rebuilt now: fresh quotes and a fresh devnet blockhash the treasury has signed.
      build = await api.demoCashOut({ userPublicKey: owner, coins })
      setPhase({ kind: 'signing', build })
      const r = await wallet.signAndSendSerialized([base64ToBytes(build.transaction)], {
        title: `Leave the ${title} orbit?`,
        pay: build.legs.map((l) => `${amount(l.amount)} ${l.symbol}`).join(', '),
        get: [`${build.usdcOut.toFixed(2)} demo USDC`],
      })
      const signature = r.outcomes[0]?.signature
      if (!signature) throw new Error(r.outcomes[0]?.error ?? 'The wallet sent nothing')
      setPhase({ kind: 'sent', build, signature, status: null, sentAt: Date.now() })
    } catch (e) {
      setError(
        e instanceof WalletTimeoutError
          ? { text: 'The wallet took longer than 90 seconds. If it sent it anyway, My orbits shows it.' }
          : demoBuyError(e),
      )
      setPhase({ kind: 'preview', build })
    }
  }

  const sent = phase.kind === 'sent' ? phase : null
  useEffect(() => {
    if (!sent || sent.gaveUp || sent.status?.state === 'confirmed' || sent.status?.state === 'failed') return
    const timer = setTimeout(async () => {
      try {
        const status = (await api.demoStatus([sent.signature])).statuses[0] ?? null
        const gaveUp = Date.now() - sent.sentAt > POLL_FOR_MS && status?.state !== 'confirmed'
        setPhase({ ...sent, status, gaveUp })
        if (status?.state === 'confirmed' && owner) {
          const done = { at: new Date().toISOString(), signature: sent.signature, usdcOut: sent.build.usdcOut }
          if (id !== EARLIER) {
            await updatePurchases(AsyncStorage, owner, (list) =>
              list.map((p) => (p.id === id ? { ...p, pending: false, cashedOut: done } : p)),
            ).catch(() => undefined)
          }
          void queryClient.invalidateQueries({ queryKey: ['demo-purchases'] })
          void queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
        }
      } catch {
        setPhase({ ...sent })
      }
    }, POLL_MS)
    return () => clearTimeout(timer)
  }, [sent, queryClient, owner, id])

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
        ) : coins.length === 0 && phase.kind !== 'sent' ? (
          <Card>
            <Text style={styles.body}>
              {purchase?.cashedOut ? 'You already left this orbit.' : 'There are no moons here to take out.'}
            </Text>
            <Button title="My orbits" variant="secondary" onPress={() => router.replace('/baskets')} />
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

        {phase.kind === 'sent' ? (
          <>
            <Card>
              <Text style={styles.h2}>
                {phase.status?.state === 'confirmed'
                  ? 'Cashed out (devnet)'
                  : phase.status?.state === 'failed'
                    ? "Leaving orbit didn't go through"
                    : phase.gaveUp
                      ? 'Not confirmed yet'
                      : 'Confirming on devnet…'}
              </Text>
              {phase.status?.state === 'confirmed' ? (
                <>
                  <OrbitLaunch
                    direction="out"
                    id={categoryId ?? 'earlier'}
                    name={title}
                    heat={basket.data?.heat.label}
                    moons={phase.build.legs.map((l) => ({ symbol: l.symbol, image: logo(l.symbol) }))}
                    label={`Left orbit: ${usdcAmount(phase.build.usdcOut)} demo USDC`}
                  />
                  <Text style={styles.body}>{usdcAmount(phase.build.usdcOut)} demo USDC is back in your wallet.</Text>
                </>
              ) : null}
              {phase.status?.state === 'failed' ? (
                <ErrorBox
                  error={{
                    text: 'The network turned this down, so your coins stayed in your wallet. Try again.',
                    detail: JSON.stringify(phase.status.err),
                  }}
                />
              ) : null}
              <Pressable onPress={() => Linking.openURL(solscanTx(phase.signature, true))} accessibilityRole="link">
                <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>View on Solscan (devnet) ›</Text>
              </Pressable>
            </Card>
            <Button title="My orbits" onPress={() => router.replace('/baskets')} />
          </>
        ) : null}
      </ScrollView>
    </>
  )
}
