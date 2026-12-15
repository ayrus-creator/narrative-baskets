import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { DemoBanner, DemoFeesNote, FaucetButton, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { OrbitCapture, OrbitLaunch, launchLabel, orbitLabel } from '@/components/celebrate'
import { Button, Card, Label, Muted, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { useWallet } from '@/components/wallet-provider'
import { fonts } from '@/components/theme'
import { api, Basket, DemoBuild, SwapStatus } from '@/lib/api'
import { demoBuyError } from '@/lib/demo'
import type { PlainError } from '@/lib/errors'
import { purchaseFromBuild, updatePurchases, upsert } from '@/lib/purchases'
import { amount, base64ToBytes, parseAmount, rejectionReasons, solscanTx, usd } from '@/lib/format'
import { secret } from '@/lib/money'
import { WalletTimeoutError } from '@/lib/mwa'
import { useHoldRings } from '@/lib/ring-pause'
import { useScrollPause } from '@/lib/scroll-activity'

const POLL_MS = 2_000
const POLL_FOR_MS = 90_000

type Phase =
  | { kind: 'form' }
  | { kind: 'building' }
  | { kind: 'preview'; build: DemoBuild }
  /** Rebuilt right before the wallet opens: a fresh devnet blockhash (~60 s) and fresh quotes. */
  | { kind: 'signing'; build: DemoBuild }
  | { kind: 'sent'; build: DemoBuild; signature: string; status: SwapStatus | null; sentAt: number; gaveUp?: boolean }

/**
 * Demo mode buy: ONE devnet transaction in which the wallet pays demo USDC to the treasury and the treasury
 * mints the basket's mock coins (amounts from live mainnet Jupiter quotes). The treasury signs first and pays
 * every fee; the wallet adds its signature and sends it (sign_and_send_transactions).
 */
export default function DemoBuyScreen() {
  const scrollPause = useScrollPause()
  // The space background holds still for the whole buy / confirm / success (or cash-out) flow.
  useHoldRings()
  const { id } = useLocalSearchParams<{ id: string }>()
  const wallet = useWallet()
  const queryClient = useQueryClient()
  const [text, setText] = useState('5')
  const [phase, setPhase] = useState<Phase>({ kind: 'form' })
  const [error, setError] = useState<PlainError | null>(null)
  const parsed = parseAmount(text)
  const owner = wallet.account?.address
  // The factsheet's query (usually cached): logos for the chrome coins and the coins left out.
  const basket = useQuery({ queryKey: ['basket', id], queryFn: () => api.basket(id) })
  const portfolio = useQuery({
    queryKey: ['demo-portfolio', owner],
    queryFn: () => api.demoPortfolio(owner!),
    enabled: !!owner,
  })

  async function preview() {
    if (!parsed.ok || !owner) return
    setError(null)
    setPhase({ kind: 'building' })
    try {
      const build = await api.demoBuild({ userPublicKey: owner, categoryId: id, amountUsd: parsed.value })
      setPhase({ kind: 'preview', build })
    } catch (e) {
      setError(demoBuyError(e))
      setPhase({ kind: 'form' })
    }
  }

  async function buy(previewed: DemoBuild) {
    if (!owner) return
    setError(null)
    setPhase({ kind: 'signing', build: previewed })
    let build = previewed
    try {
      // Rebuilt now: the treasury's signature binds the blockhash, so the wallet can't refresh it itself.
      build = await api.demoBuild({ userPublicKey: owner, categoryId: id, amountUsd: previewed.input.amountUsd })
      setPhase({ kind: 'signing', build })
      const r = await wallet.signAndSendSerialized([base64ToBytes(build.transaction)], {
        title: `Launch into the ${build.categoryName ?? 'this'} orbit?`,
        pay: `${build.input.amount} demo USDC`,
        get: build.legs.map((l) => `${amount(l.amountOut)} ${l.symbol}`),
      })
      const outcome = r.outcomes[0]
      if (!outcome?.signature) throw new Error(outcome?.error ?? 'The wallet sent nothing')
      // Recorded on the phone for My baskets (what was paid and got), pending until confirmed.
      const signature = outcome.signature
      await updatePurchases(AsyncStorage, owner, (list) => upsert(list, purchaseFromBuild(build, signature))).catch(
        () => undefined,
      )
      void queryClient.invalidateQueries({ queryKey: ['demo-purchases'] })
      setPhase({ kind: 'sent', build, signature, status: null, sentAt: Date.now() })
    } catch (e) {
      if (e instanceof WalletTimeoutError) {
        setError({
          text: 'The wallet took longer than 90 seconds. If it sent the launch anyway, the moons show in My orbits.',
        })
      } else setError(demoBuyError(e))
      setPhase({ kind: 'preview', build })
    }
  }

  // Poll the devnet status of the sent transaction.
  const sent = phase.kind === 'sent' ? phase : null
  useEffect(() => {
    if (!sent || sent.gaveUp || sent.status?.state === 'confirmed' || sent.status?.state === 'failed') return
    const timer = setTimeout(async () => {
      try {
        const { statuses } = await api.demoStatus([sent.signature])
        const status = statuses[0] ?? null
        const gaveUp = Date.now() - sent.sentAt > POLL_FOR_MS && status?.state !== 'confirmed'
        setPhase({ ...sent, status, gaveUp })
        if ((status?.state === 'confirmed' || status?.state === 'failed') && owner) {
          await updatePurchases(AsyncStorage, owner, (list) =>
            status.state === 'failed'
              ? list.filter((p) => p.id !== sent.signature)
              : list.map((p) =>
                  p.id === sent.signature ? { ...p, pending: false, confirmedAt: new Date().toISOString() } : p,
                ),
          ).catch(() => undefined)
          void queryClient.invalidateQueries({ queryKey: ['demo-purchases'] })
          void queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
        }
      } catch {
        setPhase({ ...sent })
      }
    }, POLL_MS)
    return () => clearTimeout(timer)
  }, [sent, queryClient, owner])

  return (
    <>
      <Stack.Screen options={{ title: 'Launch (demo)' }} />
      <ScrollView
        {...scrollPause}
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <DemoBanner />
        {!owner ? (
          <Card>
            <Text style={styles.body}>Connect a wallet to launch with demo USDC.</Text>
            <WalletButton />
            <TryInstantly />
          </Card>
        ) : (
          <Card>
            <View style={styles.between}>
              <Text style={styles.body}>
                Demo USDC:{' '}
                <Text style={{ fontFamily: fonts.bodyBold }}>{portfolio.data ? secret(portfolio.data.usdc) : '…'}</Text>
              </Text>
              <WalletButton />
            </View>
            <FaucetButton />
            <DemoFeesNote />
          </Card>
        )}

        {error ? <ErrorBox error={error} /> : null}
        {error?.needsUsdc && owner ? <FaucetButton variant="primary" /> : null}

        {phase.kind === 'form' || phase.kind === 'building' ? (
          <Card>
            <Text style={styles.h2}>How much (demo USDC)?</Text>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              keyboardType="decimal-pad"
              accessibilityLabel="Amount in demo USDC"
            />
            {!parsed.ok ? <Text style={{ color: colors.danger }}>{parsed.error}</Text> : null}
            <Button
              title="Preview"
              onPress={preview}
              disabled={!parsed.ok || !owner}
              loading={phase.kind === 'building'}
            />
          </Card>
        ) : null}

        {phase.kind === 'preview' || phase.kind === 'signing' ? (
          <>
            <Preview build={phase.build} basket={basket.data} />
            <Button
              title={
                phase.kind === 'signing'
                  ? 'Approve in your wallet…'
                  : `Launch into orbit for ${phase.build.input.amount} demo USDC`
              }
              onPress={() => void buy(phase.build)}
              loading={phase.kind === 'signing'}
            />
            {phase.kind === 'preview' ? (
              <Button title="Change amount" variant="secondary" onPress={() => setPhase({ kind: 'form' })} />
            ) : null}
          </>
        ) : null}

        {phase.kind === 'sent' ? (
          <>
            <Card>
              <Text style={styles.h2}>
                {phase.status?.state === 'confirmed'
                  ? 'Launched into orbit (devnet)'
                  : phase.status?.state === 'failed'
                    ? "The launch didn't go through"
                    : phase.gaveUp
                      ? 'Not confirmed yet'
                      : 'Confirming on devnet…'}
              </Text>
              {phase.status?.state === 'confirmed' ? (
                <>
                  <OrbitLaunch
                    id={phase.build.categoryId}
                    name={phase.build.categoryName ?? basket.data?.category.name ?? ''}
                    heat={basket.data?.heat.label}
                    moons={phase.build.legs.map((l) => ({
                      symbol: l.symbol,
                      image: basket.data?.tokens.find((t) => t.coinId === l.coinId)?.image ?? null,
                    }))}
                    label={launchLabel(phase.build.categoryName ?? basket.data?.category.name, phase.build.legs.length)}
                  />
                  <Muted>
                    {phase.build.legs.map((l) => `${amount(l.amountOut)} ${l.symbol}`).join(' · ')} for{' '}
                    {phase.build.input.amount} demo USDC.
                  </Muted>
                </>
              ) : null}
              {phase.status?.state === 'failed' ? (
                <ErrorBox
                  error={{
                    text: 'The network turned this launch down, so no demo USDC was spent. Try again.',
                    detail: JSON.stringify(phase.status.err),
                  }}
                />
              ) : null}
              <Pressable onPress={() => Linking.openURL(solscanTx(phase.signature, true))} accessibilityRole="link">
                <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>View on Solscan (devnet) ›</Text>
              </Pressable>
            </Card>
            <Button title="My orbits" onPress={() => router.push('/baskets')} />
            <Button title="Launch again" variant="secondary" onPress={() => setPhase({ kind: 'form' })} />
          </>
        ) : null}
      </ScrollView>
    </>
  )
}

function Preview({ build, basket }: { build: DemoBuild; basket?: Basket }) {
  const logo = (coinId: string) => basket?.tokens.find((t) => t.coinId === coinId)?.image ?? null
  const left = basket?.rejected ?? []
  return (
    <>
      <Card>
        <Label>{orbitLabel(build.categoryName ?? basket?.category.name, build.legs.length)}</Label>
        <OrbitCapture
          id={build.categoryId}
          name={build.categoryName ?? basket?.category.name ?? ''}
          heat={basket?.heat.label}
          moons={build.legs.map((l) => ({
            symbol: l.symbol,
            image: logo(l.coinId),
            caption: `${Math.round(l.weight * 100)}%`,
          }))}
          rejected={left.map((r) => ({
            symbol: r.symbol,
            image: r.image,
            reason: rejectionReasons(r)[0] ?? 'Failed a safety check',
          }))}
        />
      </Card>
      <SectionTitle>You get (mock coins on devnet)</SectionTitle>
      {build.legs.map((l) => (
        <Card key={l.coinId}>
          <View style={styles.between}>
            <Text style={styles.h2}>{l.symbol}</Text>
            <Muted>{Math.round(l.weight * 100)}%</Muted>
          </View>
          <Text style={styles.body}>
            {amount(l.amountOut)} {l.symbol} for {usd(l.usdIn)}
          </Text>
          <Muted>
            {l.amountSource === 'jupiter'
              ? `Live Jupiter mainnet quote${l.route.length ? ` via ${l.route.join(' → ')}` : ''}`
              : 'From the CoinGecko price (no Jupiter quote right now)'}
          </Muted>
        </Card>
      ))}
      <Card>
        <Text style={styles.body}>
          You pay <Text style={{ fontFamily: fonts.bodyBold }}>{build.input.amount} demo USDC</Text>. Network fees and
          token accounts: paid by the demo treasury.
        </Text>
        <CoinGeckoAttribution />
        {build.warnings.map((w) => (
          <Text key={w} style={{ color: colors.warn }}>
            {w}
          </Text>
        ))}
      </Card>
    </>
  )
}
