import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BasketSparkline } from '@/components/charts'
import { CoinStack } from '@/components/chrome-coin'
import { Stagger } from '@/components/motion'
import { fonts } from '@/components/theme'
import {
  Bullets,
  Button,
  Card,
  Label,
  LiveLoading,
  Muted,
  RiskPill,
  SectionTitle,
  Trend,
  colors,
  heatTone,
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
            <Text style={[styles.title, { fontSize: 22 }]}>Narrative Baskets</Text>
          </Pressable>
          <View style={styles.row}>
            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={10}
            >
              <Text style={{ fontSize: 22, color: colors.text, padding: 8 }}>⚙</Text>
            </Pressable>
            <WalletButton />
          </View>
        </View>
        <IdentityBadge />
        {firstRun ? null : <BalanceCard onPress={() => router.push('/portfolio')} />}
        <CoinSearch />
        <ModeSwitch />
        <DemoBanner />
        {firstRun ? null : <TryInstantly />}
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
            {q.data.narratives.map((n, i) => (
              <Stagger key={n.id} index={i}>
                <ThemeCard n={n} />
              </Stagger>
            ))}

            <SectionTitle>Watchlist</SectionTitle>
            <Muted>
              Almost there: only 2–3 coins pass every check (a basket needs {q.data.watchlist[0]?.needed ?? 4}). Not
              buyable.
            </Muted>
            {q.data.watchlist.length === 0 ? <Muted>Nothing on the watchlist right now.</Muted> : null}
            {q.data.watchlist.map((n, i) => (
              <Stagger key={n.id} index={q.data.narratives.length + i}>
                <WatchCard n={n} />
              </Stagger>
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
    <Card
      accent={heatTone[n.heat.label]}
      onPress={() => router.push({ pathname: '/basket/[id]', params: { id: n.id, name: n.name } })}
    >
      <View style={styles.between}>
        <Text style={[styles.h2, { flexShrink: 1 }]}>{n.name}</Text>
        <CoinStack coins={coins} size={28} max={4} />
      </View>
      <Trend heat={n.heat} />
      <BasketSparkline categoryId={n.id} />
      <View style={styles.row}>
        <Label>{coins.length} coins</Label>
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
    <Card
      accent={heatTone.COOLING}
      onPress={() => router.push({ pathname: '/watchlist/[id]', params: { id: n.id, name: n.name } })}
    >
      <Text style={styles.h2}>{n.name}</Text>
      <Trend heat={n.heat} />
      <Text style={styles.body}>
        Not buyable yet: needs {n.needed ?? 4} safe coins, has {passing}
        {n.passingTokens?.length ? ` (${n.passingTokens.join(', ')})` : ''}
      </Text>
      <Label>Why the others don’t</Label>
      <Bullets items={n.gates.topFailureReasons.map((r) => r.plain)} color={colors.muted} />
      <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>See every coin ›</Text>
    </Card>
  )
}
