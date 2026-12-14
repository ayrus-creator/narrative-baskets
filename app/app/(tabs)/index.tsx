import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BalanceCard } from '@/components/balance-card'
import { DemoBanner, DemoFeesNote, FaucetButton, TryInstantly } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { Stagger } from '@/components/motion'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { Button, LiveLoading, Muted, SectionTitle, styles } from '@/components/ui'
import { useFirstRun, Welcome } from '@/components/welcome'
import { useMode } from '@/components/mode-provider'
import { WalletButton } from '@/components/wallet-button'
import { api } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { timeAgo } from '@/lib/format'

/** Home tab: "Your money" over the coin wheel, the buyable themes and the watchlist. */
export default function HomeScreen() {
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), refetchInterval: 5 * 60_000 })
  const { isDemo } = useMode()
  const firstRun = useFirstRun()

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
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
          <WalletButton />
        </View>

        {firstRun ? (
          <Welcome />
        ) : (
          <>
            <BalanceCard onPress={() => router.push('/baskets')} />
            <DemoBanner />
            <TryInstantly />
            {isDemo ? (
              <View style={{ gap: 8 }}>
                <FaucetButton />
                <DemoFeesNote />
              </View>
            ) : null}
            {q.isPending ? (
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
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}
