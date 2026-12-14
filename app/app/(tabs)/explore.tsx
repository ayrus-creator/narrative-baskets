import { useQuery } from '@tanstack/react-query'
import { ScrollView, Text } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CoinSearch } from '@/components/coin-search'
import { Stagger } from '@/components/motion'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { LiveLoading, Muted, SectionTitle, styles } from '@/components/ui'
import { api } from '@/lib/api'

/** Explore tab: check any coin (price, chart, safety verdict), and the themes heating up fastest. */
export default function ExploreScreen() {
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), refetchInterval: 5 * 60_000 })
  const trending = q.data
    ? [...q.data.narratives, ...q.data.watchlist].sort((a, b) => b.heat.score - a.heat.score).slice(0, 6)
    : []
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.title, { fontSize: 28 }]}>Explore</Text>
        <Muted>Search any coin for its price, chart and whether it can hold orbit.</Muted>
        <CoinSearch />
        <SectionTitle>Trending planets</SectionTitle>
        {q.isPending ? <LiveLoading failures={q.failureCount} /> : null}
        {q.data && trending.length === 0 ? <Muted>No planets right now.</Muted> : null}
        {trending.map((n, i) => (
          <Stagger key={n.id} index={i}>
            {n.flag === 'basketable' ? <ThemeCard n={n} /> : <WatchCard n={n} />}
          </Stagger>
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}
