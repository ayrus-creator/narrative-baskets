import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Bullets,
  Button,
  Card,
  LiveLoading,
  Muted,
  RiskPill,
  SectionTitle,
  Trend,
  colors,
  styles,
} from '@/components/ui'
import { BalanceCard } from '@/components/balance-card'
import { CoinSearch } from '@/components/coin-search'
import { DemoBanner, DemoFeesNote, FaucetButton, ModeSwitch, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { IdentityBadge } from '@/components/identity'
import { useFirstRun, Welcome } from '@/components/welcome'
import { useMode } from '@/components/mode-provider'
import { WalletButton } from '@/components/wallet-button'
import { api, Narrative } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { costPct, timeAgo } from '@/lib/format'

export default function HomeScreen() {
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), refetchInterval: 5 * 60_000 })
  const { isDemo } = useMode()
  const firstRun = useFirstRun()

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <View style={styles.between}>
          {/* Long-press the title for the wallet test screen (kept out of sight). */}
          <Pressable
            onLongPress={() => router.push('/debug')}
            delayLongPress={800}
            accessibilityLabel="Narrative Baskets"
          >
            <Text style={styles.title}>Narrative Baskets</Text>
          </Pressable>
          <View style={styles.row}>
            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={10}
            >
              <Text style={{ fontSize: 22, color: colors.primary }}>⚙</Text>
            </Pressable>
            <WalletButton />
          </View>
        </View>
        <CoinSearch />
        <IdentityBadge />
        <Muted>Buy a Solana theme as one safety-checked basket of coins.</Muted>
        <ModeSwitch />
        <DemoBanner />
        {firstRun ? null : <TryInstantly />}
        <BalanceCard onPress={() => router.push('/portfolio')} />
        {isDemo && !firstRun ? (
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

        {firstRun ? (
          <Welcome />
        ) : q.isPending ? (
          <LiveLoading failures={q.failureCount} />
        ) : q.isError ? (
          <ErrorBox error={plainError(q.error)}>
            <Button title="Try again" variant="secondary" onPress={() => void q.refetch()} />
          </ErrorBox>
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
      </View>
      <Trend heat={n.heat} />
      <View style={styles.row}>
        <Text style={styles.body}>{coins.length} coins</Text>
        {n.riskometer ? <RiskPill level={n.riskometer.level} /> : null}
        {n.basketExitCost != null ? <Muted>Cost to cash out now: {costPct(n.basketExitCost)}</Muted> : null}
      </View>
      <Muted>{coins.map((c) => c.symbol).join(' · ')}</Muted>
    </Card>
  )
}

function WatchCard({ n }: { n: Narrative }) {
  const passing = n.passingTokens?.length ?? n.gates.passed
  return (
    <Card onPress={() => router.push({ pathname: '/watchlist/[id]', params: { id: n.id, name: n.name } })}>
      <Text style={styles.h2}>{n.name}</Text>
      <Trend heat={n.heat} />
      <Text style={styles.body}>
        Not buyable yet: needs {n.needed ?? 4} safe coins, has {passing}
        {n.passingTokens?.length ? ` (${n.passingTokens.join(', ')})` : ''}
      </Text>
      <Text style={styles.muted}>Why the others don’t:</Text>
      <Bullets items={n.gates.topFailureReasons.map((r) => r.plain)} />
      <Text style={{ color: colors.primary, fontWeight: '600' }}>See every coin ›</Text>
    </Card>
  )
}
