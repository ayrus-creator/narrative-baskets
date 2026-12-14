import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { DemoBanner, DemoFeesNote, FaucetButton } from '@/components/demo'
import { useMode } from '@/components/mode-provider'
import { Banner, Card, Loading, Muted, SectionTitle, colors, styles } from '@/components/ui'
import { WalletButton } from '@/components/wallet-button'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
import { amount, solscanAccount, timeAgo, usd } from '@/lib/format'

/** My baskets (Demo mode): the wallet's mock coins on devnet, valued at real mainnet prices. */
export default function PortfolioScreen() {
  const { isDemo } = useMode()
  const { account } = useWallet()
  const owner = account?.address
  const q = useQuery({
    queryKey: ['demo-portfolio', owner],
    queryFn: () => api.demoPortfolio(owner!),
    enabled: !!owner && isDemo,
    refetchInterval: 60_000,
  })

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <DemoBanner />
      {!isDemo ? (
        <Banner kind="info">My baskets shows Demo mode holdings. Switch to Demo (devnet) on the home screen.</Banner>
      ) : !owner ? (
        <Card>
          <Text style={styles.body}>Connect a wallet to see your demo baskets.</Text>
          <WalletButton />
        </Card>
      ) : q.isPending ? (
        <Loading text="Reading devnet balances…" />
      ) : q.isError ? (
        <Banner kind="danger">{q.error.message}</Banner>
      ) : (
        <>
          <Card>
            <Muted>Value at real mainnet prices</Muted>
            <Text style={styles.title}>{usd(q.data.totalUsd)}</Text>
            <Text style={styles.body}>
              + <Text style={{ fontWeight: '700' }}>{q.data.usdc}</Text> demo USDC
            </Text>
            {q.data.snapshotUpdatedAt ? <Muted>Prices updated {timeAgo(q.data.snapshotUpdatedAt)}</Muted> : null}
            <Pressable onPress={() => Linking.openURL(solscanAccount(q.data.owner, true))} accessibilityRole="link">
              <Text style={{ color: colors.primary, fontWeight: '600' }}>Wallet on Solscan (devnet) ›</Text>
            </Pressable>
          </Card>
          <FaucetButton />
          <DemoFeesNote />

          <SectionTitle>Coins ({q.data.holdings.length})</SectionTitle>
          {q.data.holdings.length === 0 ? (
            <Muted>No demo coins yet: pick a theme on the home screen and buy it.</Muted>
          ) : null}
          {q.data.holdings.map((h) => (
            <Card key={h.devnetMint}>
              <View style={styles.between}>
                <Text style={styles.h2}>{h.symbol}</Text>
                <Text style={styles.h2}>{h.valueUsd != null ? usd(h.valueUsd) : '–'}</Text>
              </View>
              <Text style={styles.body}>
                {amount(h.amount)} {h.symbol}
                {h.priceUsd != null ? ` × ${usd(h.priceUsd)}` : ''}
              </Text>
              <Muted>{h.name}</Muted>
              {h.themes.length ? (
                <View style={styles.row}>
                  {h.themes.map((t) => (
                    <Pressable
                      key={t.id}
                      onPress={() => router.push({ pathname: '/basket/[id]', params: { id: t.id, name: t.name } })}
                      accessibilityRole="link"
                    >
                      <Text style={{ color: colors.primary }}>{t.name} ›</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </Card>
          ))}
        </>
      )}
    </ScrollView>
  )
}
