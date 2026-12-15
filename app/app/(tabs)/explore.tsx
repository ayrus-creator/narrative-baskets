import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, ListRenderItem, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CoinSearch } from '@/components/coin-search'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import {
  LIST_TUNING,
  RowVisibility,
  RowVisibilityContext,
  ThemeRow,
  ThemeRowView,
  entranceTracker,
  themeRowKey,
} from '@/components/theme-list'
import { LiveLoading, Muted, SectionTitle, styles } from '@/components/ui'
import { api } from '@/lib/api'
import { useScrollPause } from '@/lib/scroll-activity'
import { sortedThemes, themeCountLabel } from '@/lib/themes'

/**
 * Explore tab: check any coin (price, chart, and the safety verdict for Solana coins), and every theme: ready to
 * launch first by heat, then Forming. Only the cards on screen animate their orbits.
 */
export default function ExploreScreen() {
  const q = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), refetchInterval: 5 * 60_000 })
  const scroll = useScrollPause()
  const entrance = useRef(entranceTracker()).current
  const [visibility] = useState(() => new RowVisibility())

  const rows = useMemo((): ThemeRow[] => {
    if (!q.data) return []
    const all = sortedThemes(q.data)
    if (all.length === 0) return [{ type: 'note', key: 'n-none', text: 'No planets right now.' }]
    return all.map((n) =>
      n.flag === 'basketable' ? { type: 'theme', key: `t-${n.id}`, n } : { type: 'watch', key: `w-${n.id}`, n },
    )
  }, [q.data])

  const renderItem = useCallback<ListRenderItem<ThemeRow>>(
    ({ item }) => <ThemeRowView row={item} enter={item.type === 'note' ? null : entrance(item.key)} />,
    [entrance],
  )

  const header = (
    <View style={{ gap: 14 }}>
      <Text style={[styles.title, { fontSize: 28 }]}>Explore</Text>
      <Muted>Search any coin for its price, chart and whether it can hold orbit.</Muted>
      <CoinSearch />
      <SectionTitle>Planets</SectionTitle>
      {q.data ? <Muted testID="theme-count">{themeCountLabel(q.data)}</Muted> : null}
      {q.isPending ? <LiveLoading failures={q.failureCount} /> : null}
    </View>
  )

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <RowVisibilityContext.Provider value={visibility}>
        <FlatList
          data={rows}
          keyExtractor={themeRowKey}
          renderItem={renderItem}
          ListHeaderComponent={header}
          contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
          keyboardShouldPersistTaps="handled"
          {...LIST_TUNING}
          {...scroll}
          viewabilityConfig={visibility.viewabilityConfig}
          onViewableItemsChanged={visibility.onViewableItemsChanged}
        />
      </RowVisibilityContext.Provider>
    </SafeAreaView>
  )
}
