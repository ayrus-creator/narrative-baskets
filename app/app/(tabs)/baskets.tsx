import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { BalanceCard } from '@/components/balance-card'
import { BasketSparkline } from '@/components/charts'
import { OrbitSystem } from '@/components/orbit'
import { Stagger } from '@/components/motion'
import { fonts } from '@/components/theme'
import { DemoBanner, DemoFeesNote, FaucetButton, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { useDemoBook } from '@/components/guardian'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import { useMode } from '@/components/mode-provider'
import { useSettings } from '@/components/settings-provider'
import { ShareButton } from '@/components/share-card'
import { Banner, Button, Card, Loading, Muted, PnL, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { api } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { amount, solscanAccount, timeAgo, usd } from '@/lib/format'
import { EARLIER, GuardianWarning, isOpen, openPurchases, Purchase, untracked, valuePurchase } from '@/lib/purchases'
import { useScrollPause } from '@/lib/scroll-activity'
import { CARD_COIN_SCALE } from '@/components/theme-cards'

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })

/** My baskets (Demo mode): each basket bought, its value now at mainnet prices, profit or loss, warnings. */
export default function PortfolioScreen() {
  const scrollPause = useScrollPause()
  const { isDemo } = useMode()
  useSettings() // re-render when the currency or "hide amounts" changes
  const { owner, purchases, portfolio, check, prices, warnings } = useDemoBook()
  const list = purchases.data ?? []
  const open = openPurchases(list)
  const closed = list.filter((p) => !isOpen(p))
  const earlier = untracked(portfolio.data?.holdings ?? [], open)
  const earlierValue = earlier.reduce((s, h) => s + (h.valueUsd ?? 0), 0)

  const refreshing = portfolio.isRefetching || check.isRefetching
  const refresh = () => {
    void purchases.refetch()
    void portfolio.refetch()
    void check.refetch()
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        {...scrollPause}
        contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <Text style={[styles.title, { fontSize: 28 }]}>My orbits</Text>
        <DemoBanner />
        {!isDemo ? (
          <Banner kind="info">My orbits shows Demo mode orbits. Switch to Demo (devnet) on the Profile tab.</Banner>
        ) : !owner ? (
          <Card>
            <Text style={styles.body}>Connect a wallet to see your demo orbits.</Text>
            <WalletButton />
            <TryInstantly />
          </Card>
        ) : portfolio.isPending || purchases.isPending ? (
          <Loading text="Reading your devnet wallet…" />
        ) : portfolio.isError ? (
          <ErrorBox error={plainError(portfolio.error)}>
            <Button title="Try again" variant="secondary" onPress={refresh} />
          </ErrorBox>
        ) : (
          <>
            <BalanceCard />
            <FaucetButton />

            <SectionTitle>Your orbits ({open.length})</SectionTitle>
            {open.length === 0 && earlier.length === 0 ? (
              <Muted>No orbits yet: pick a planet on Home and launch into its orbit.</Muted>
            ) : null}
            {open.map((p, i) => (
              <Stagger key={p.id} index={i} style={{ gap: 12 }}>
                <PurchaseCard p={p} prices={prices} warnings={warnings.filter((w) => w.purchaseId === p.id)} />
              </Stagger>
            ))}

            {earlier.length ? (
              <Card>
                <View style={styles.between}>
                  <Text style={styles.h2}>Earlier coins</Text>
                  <Text style={styles.h2}>{usd(earlierValue)}</Text>
                </View>
                <Muted>
                  Coins in this wallet from buys this phone didn’t record (bought before this version, or elsewhere).
                </Muted>
                {earlier.map((h) => (
                  <Text key={h.devnetMint} style={styles.body}>
                    {amount(h.amount)} {h.symbol}
                    {h.valueUsd != null ? ` · ${usd(h.valueUsd)}` : ''}
                  </Text>
                ))}
                <Button
                  title="Leave orbit"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/cashout/[id]', params: { id: EARLIER } })}
                />
              </Card>
            ) : null}

            {closed.length ? <SectionTitle>Past orbits ({closed.length})</SectionTitle> : null}
            {closed.map((p) => (
              <PastOrbit key={p.id} p={p} />
            ))}

            {portfolio.data?.snapshotUpdatedAt ? (
              <Muted>Prices updated {timeAgo(portfolio.data.snapshotUpdatedAt)}</Muted>
            ) : null}
            <CoinGeckoAttribution />
            <Pressable onPress={() => Linking.openURL(solscanAccount(owner, true))} accessibilityRole="link">
              <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi, paddingVertical: 12 }}>
                Wallet on Solscan (devnet) ›
              </Text>
            </Pressable>
            <DemoFeesNote />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

/** A closed orbit: what it paid and what it returned (unknown when only empty balances showed it was left). */
function PastOrbit({ p }: { p: Purchase }) {
  const out = p.cashedOut!.usdcOut
  return (
    <Card>
      <View style={styles.between}>
        <Text style={styles.h2}>{p.categoryName}</Text>
        {out != null ? <PnL usd={out - p.paidUsd} pct={p.paidUsd > 0 ? (out - p.paidUsd) / p.paidUsd : null} /> : null}
      </View>
      <Muted>
        Launched {day(p.boughtAt)} for {usd(p.paidUsd)} · left {day(p.cashedOut!.at)}
        {out != null ? `, returned ${usd(out)}` : ''}
      </Muted>
      {out == null ? (
        <Muted>Its coins left this wallet; the amount returned wasn’t recorded on this phone.</Muted>
      ) : null}
    </Card>
  )
}

function PurchaseCard({
  p,
  prices,
  warnings,
}: {
  p: Purchase
  prices: Map<string, number>
  warnings: GuardianWarning[]
}) {
  useSettings()
  // The theme's factsheet (shared with its screen, usually cached): today's heat picks the body it circles.
  const theme = useQuery({
    queryKey: ['basket', p.categoryId],
    queryFn: () => api.basket(p.categoryId),
    staleTime: 300_000,
  })
  const v = valuePurchase(p, prices)
  const cashOut = () => router.push({ pathname: '/cashout/[id]', params: { id: p.id } })
  return (
    <>
      {warnings.map((w) => (
        <View
          key={w.key}
          style={{
            backgroundColor: colors.warnBg,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: 'rgba(239,153,88,0.3)',
            padding: 14,
            gap: 8,
          }}
        >
          <Text style={{ color: colors.warn, fontFamily: fonts.bodyBold }}>⚠ {w.text}</Text>
          {w.detail ? <Text style={{ color: colors.warn }}>{w.detail}</Text> : null}
          <Button title={`Leave the ${p.categoryName} orbit`} onPress={cashOut} />
        </View>
      ))}
      <Card>
        <View style={styles.between}>
          <Pressable
            onPress={() =>
              router.push({ pathname: '/basket/[id]', params: { id: p.categoryId, name: p.categoryName } })
            }
            accessibilityRole="link"
            style={{ flexShrink: 1 }}
          >
            <Text style={styles.h2}>{p.categoryName} ›</Text>
          </Pressable>
          <Text style={styles.h2}>{v.valueUsd != null ? usd(v.valueUsd) : '–'}</Text>
        </View>
        <View style={styles.between}>
          <Muted>
            Bought {day(p.boughtAt)} for {usd(p.paidUsd)}
            {p.pending ? ' · confirming…' : ''}
          </Muted>
          <PnL usd={v.pnlUsd} pct={v.pnlPct} />
        </View>
        <OrbitSystem
          id={p.categoryId}
          name={p.categoryName}
          heat={theme.data?.heat.label}
          temperature={theme.data?.heat.temperature}
          moons={p.coins}
          height={170}
          turnMs={40_000}
          coinScale={CARD_COIN_SCALE}
          paused
          detail={false}
        />
        <BasketSparkline categoryId={p.categoryId} />
        {v.coins.map((c) => (
          <View key={c.mainnetMint} style={styles.between}>
            <Text style={styles.body}>
              {amount(c.amount)} {c.symbol}
            </Text>
            <Muted>{c.valueUsd != null ? usd(c.valueUsd) : 'no price now'}</Muted>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Leave orbit" variant="secondary" onPress={cashOut} disabled={p.pending} />
          </View>
          <View style={{ flex: 1 }}>
            <ShareButton
              categoryId={p.categoryId}
              data={{ themeName: p.categoryName, coins: p.coins.map((c) => c.symbol), bought: true }}
            />
          </View>
        </View>
      </Card>
    </>
  )
}
