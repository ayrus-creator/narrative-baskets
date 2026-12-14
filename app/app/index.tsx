import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Banner,
  Bullets,
  Button,
  Card,
  HeatPill,
  Loading,
  Muted,
  RiskPill,
  SectionTitle,
  colors,
  styles,
} from '@/components/ui'
import { DemoBanner, DemoFeesNote, FaucetButton, ModeSwitch } from '@/components/demo'
import { useMode } from '@/components/mode-provider'
import { WalletButton } from '@/components/wallet-button'
import { api, Narrative } from '@/lib/api'
import { costPct, timeAgo } from '@/lib/format'

export default function HomeScreen() {
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), refetchInterval: 5 * 60_000 })
  const { isDemo } = useMode()

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <View style={styles.between}>
          <Text style={styles.title}>Narrative Baskets</Text>
          <WalletButton />
        </View>
        <Muted>Buy a Solana theme as one safety-checked basket of coins.</Muted>
        <ModeSwitch />
        <DemoBanner />
        {isDemo ? (
          <View style={{ gap: 8 }}>
            <Muted>
              Themes, safety checks, baskets and amounts all come from live mainnet data; only the buying happens on
              devnet, with demo USDC.
            </Muted>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FaucetButton />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="My baskets" variant="secondary" onPress={() => router.push('/portfolio')} />
              </View>
            </View>
            <DemoFeesNote />
          </View>
        ) : null}

        {q.isPending ? (
          <Loading text="Loading themes…" />
        ) : q.isError ? (
          <Banner kind="danger">{q.error.message}</Banner>
        ) : (
          <>
            <SectionTitle right={<Muted>updated {timeAgo(q.data.updatedAt)}</Muted>}>Buyable themes</SectionTitle>
            {q.data.narratives.length === 0 ? <Muted>No theme passes every check right now.</Muted> : null}
            {q.data.narratives.map((n) => (
              <ThemeCard key={n.id} n={n} />
            ))}

            <SectionTitle>Watchlist</SectionTitle>
            <Muted>
              Almost there: only 2–3 coins pass every check (a basket needs {q.data.watchlist[0]?.needed ?? 4}). Not
              buyable.
            </Muted>
            {q.data.watchlist.length === 0 ? <Muted>Nothing on the watchlist right now.</Muted> : null}
            {q.data.watchlist.map((n) => (
              <WatchCard key={n.id} n={n} />
            ))}
          </>
        )}
        <Pressable onPress={() => router.push('/debug')} accessibilityRole="link" style={{ paddingVertical: 16 }}>
          <Muted>Wallet test (debug) ›</Muted>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

function ThemeCard({ n }: { n: Narrative }) {
  const coins = n.basket?.tokens ?? []
  return (
    <Card onPress={() => router.push({ pathname: '/basket/[id]', params: { id: n.id, name: n.name } })}>
      <View style={styles.between}>
        <Text style={styles.h2}>{n.name}</Text>
        <HeatPill label={n.heat.label} />
      </View>
      <View style={styles.row}>
        <Text style={styles.body}>{coins.length} coins</Text>
        {n.riskometer ? <RiskPill level={n.riskometer.level} /> : null}
        {n.basketExitCost != null ? <Muted>sell-all cost {costPct(n.basketExitCost)}</Muted> : null}
      </View>
      <Muted>{coins.map((c) => c.symbol).join(' · ')}</Muted>
    </Card>
  )
}

function WatchCard({ n }: { n: Narrative }) {
  return (
    <Card>
      <View style={styles.between}>
        <Text style={styles.h2}>{n.name}</Text>
        <HeatPill label={n.heat.label} />
      </View>
      <Text style={styles.body}>
        {n.passingTokens?.length ?? n.gates.passed} of {n.needed ?? 4} coins pass
        {n.passingTokens?.length ? `: ${n.passingTokens.join(', ')}` : ''}
      </Text>
      {n.reason ? <Text style={[styles.muted, { color: colors.danger }]}>{n.reason}</Text> : null}
      <Text style={styles.muted}>Why the others don’t:</Text>
      <Bullets items={n.gates.topFailureReasons.map((r) => r.plain)} />
    </Card>
  )
}
