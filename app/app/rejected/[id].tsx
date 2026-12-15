import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams } from 'expo-router'
import { FlatList, Text, View } from 'react-native'
import { ErrorBox } from '@/components/error-box'
import { ChromeCoin, LockBadge } from '@/components/chrome-coin'
import { Stagger } from '@/components/motion'
import { Bullets, Card, LiveLoading, Muted, colors, styles } from '@/components/ui'
import { api, RejectedToken } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { rejectionReasons, stageLabel } from '@/lib/format'
import { useScrollPause } from '@/lib/scroll-activity'

/** Every coin of a theme that didn't make its basket, with the plain reasons why. */
export default function RejectedScreen() {
  const scrollPause = useScrollPause()
  const { id } = useLocalSearchParams<{ id: string }>()
  // Same query as the factsheet: usually already cached.
  const q = useQuery({ queryKey: ['basket', id], queryFn: () => api.basket(id) })

  return (
    <>
      <Stack.Screen
        options={{ title: q.data ? `Couldn’t hold the ${q.data.category.name} orbit` : 'Couldn’t hold orbit' }}
      />
      {q.isPending ? (
        <View style={[styles.screen, styles.content]}>
          <LiveLoading failures={q.failureCount} />
        </View>
      ) : q.isError ? (
        <View style={[styles.screen, styles.content]}>
          <ErrorBox error={plainError(q.error)} />
        </View>
      ) : (
        <FlatList
          {...scrollPause}
          style={styles.screen}
          contentContainerStyle={styles.content}
          data={q.data.rejected}
          keyExtractor={(r, i) => `${r.coinId}:${i}`}
          ListHeaderComponent={
            <Muted>
              {q.data.rejected.length} {q.data.rejected.length === 1 ? 'coin' : 'coins'} in this theme couldn’t hold
              orbit. Here is why, coin by coin.
            </Muted>
          }
          ListEmptyComponent={<Muted>Every coin in this theme holds orbit.</Muted>}
          renderItem={({ item, index }) => (
            <Stagger index={index} style={{ marginBottom: 12 }}>
              <RejectedCard r={item} />
            </Stagger>
          )}
        />
      )}
    </>
  )
}

function RejectedCard({ r }: { r: RejectedToken }) {
  return (
    <Card>
      <View style={styles.between}>
        <View style={[styles.row, { flexShrink: 1, flexWrap: 'nowrap' }]}>
          <View>
            <ChromeCoin symbol={r.symbol} image={r.image} size={40} finish="dark" />
            <LockBadge />
          </View>
          <Text style={[styles.h2, { flexShrink: 1 }]}>
            {r.symbol} <Text style={styles.muted}>{r.name}</Text>
          </Text>
        </View>
        <Muted>{stageLabel[r.stage]}</Muted>
      </View>
      <Bullets items={rejectionReasons(r)} color={colors.muted} />
    </Card>
  )
}
