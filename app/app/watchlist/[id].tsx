import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { ErrorBox } from '@/components/error-box'
import { ChromeCoin, LockBadge } from '@/components/chrome-coin'
import { palette } from '@/components/theme'
import { Banner, Bullets, Card, LiveLoading, Muted, SectionTitle, Trend, colors, styles } from '@/components/ui'
import { api, HeatLabel, WatchCoin } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { timeAgo } from '@/lib/format'
import { useScrollPause } from '@/lib/scroll-activity'

const LABEL: Record<string, HeatLabel> = { Rising: 'HOT', Steady: 'WARM', Fading: 'COOLING' }

/**
 * A Forming planet (1–2 safe coins; an orbit needs 3): viewable, not buyable. Every coin, the safe ones with their
 * checks, the rest grouped by why they fail; any coin opens its price chart.
 */
export default function WatchlistScreen() {
  const scrollPause = useScrollPause()
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>()
  const q = useQuery({ queryKey: ['watchlist', id], queryFn: () => api.watchlist(id) })

  return (
    <>
      <Stack.Screen options={{ title: q.data?.name ?? name ?? 'Forming planet' }} />
      <ScrollView
        {...scrollPause}
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        {q.isPending ? (
          <LiveLoading failures={q.failureCount} />
        ) : q.isError ? (
          <ErrorBox error={plainError(q.error)} />
        ) : (
          <>
            <Banner kind="warn">{q.data.banner}</Banner>
            <Card>
              <Text style={styles.h2}>{q.data.name}</Text>
              <Trend heat={{ label: LABEL[q.data.trend] ?? 'WARM', score: 0, relativeStrength: q.data.vsSolana7d }} />
              <Muted>
                An orbit needs {q.data.needed} coins that pass every safety check; this planet is still forming. Updated{' '}
                {timeAgo(q.data.updatedAt)}.
              </Muted>
            </Card>

            <SectionTitle>Safe coins ({q.data.passed.length})</SectionTitle>
            <Muted>Tap any coin for its price chart.</Muted>
            {q.data.passed.map((c) => (
              <CoinCard key={c.coinId} c={c} ok />
            ))}

            {q.data.failedGroups.map((g) => (
              <View key={g.check} style={{ gap: 12 }}>
                <SectionTitle>{g.title}</SectionTitle>
                {g.coins.map((c) => (
                  <CoinCard key={c.coinId} c={c} />
                ))}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </>
  )
}

function CoinCard({ c, ok }: { c: WatchCoin; ok?: boolean }) {
  return (
    <Card
      onPress={() =>
        router.push({
          pathname: '/coin/[id]',
          params: { id: c.coinId, symbol: c.symbol, name: c.name, ...(c.mint ? { mint: c.mint } : {}) },
        })
      }
    >
      <View style={[styles.row, { flexWrap: 'nowrap' }]}>
        <View>
          <ChromeCoin symbol={c.symbol} size={40} finish={ok ? 'chrome' : 'dark'} />
          {ok ? null : <LockBadge />}
        </View>
        <Text style={[styles.h2, { flexShrink: 1 }]}>
          {ok ? <Text style={{ color: palette.text }}>✓ </Text> : null}
          {c.symbol} <Text style={styles.muted}>{c.name}</Text>
        </Text>
      </View>
      {ok ? (
        <Bullets items={c.plain} color={colors.muted} />
      ) : (
        <Bullets items={c.failures.map((f) => f.plain)} color={colors.danger} />
      )}
    </Card>
  )
}
