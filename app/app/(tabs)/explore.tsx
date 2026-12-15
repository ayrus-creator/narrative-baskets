import { FlashList, type ListRenderItem } from '@shopify/flash-list'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CoinSearch } from '@/components/coin-search'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import {
  LIST_TUNING,
  RowVisibility,
  RowVisibilityContext,
  ThemeRow,
  ThemeRowView,
  entranceTracker,
  SKELETON_ROWS,
  themeRowKey,
  themeRowType,
} from '@/components/theme-list'
import { LiveLoading, Muted, SectionTitle, styles } from '@/components/ui'
import type { Narrative } from '@/lib/api'
import { useScrollPause } from '@/lib/scroll-activity'
import { isBundledThemes, prefetchTheme, useThemes } from '@/lib/theme-cache'
import { type HeatFilter, type ThemeSort, emptyBandNote, heatCounts, sortedThemes, themeCountLabel } from '@/lib/themes'
import { ThemeControls } from '@/components/theme-controls'

/**
 * Explore tab: check any coin (price, chart, and the safety verdict for Solana coins), and every theme: ready to
 * launch first by heat, then Forming. Only the cards on screen animate their orbits.
 */
const seenTheme = (n: Narrative) => prefetchTheme(n.id)

export default function ExploreScreen() {
  const q = useThemes()
  const scroll = useScrollPause()
  const entrance = useRef(entranceTracker()).current
  const [visibility] = useState(() => new RowVisibility(seenTheme))

  const [filter, setFilter] = useState<HeatFilter>('all')
  const [sort, setSort] = useState<ThemeSort>('hottest')
  const rows = useMemo((): ThemeRow[] => {
    if (!q.data) return q.isPending ? SKELETON_ROWS : []
    const all = sortedThemes(q.data, sort, filter)
    if (all.length === 0) return [{ type: 'note', key: 'n-none', text: emptyBandNote(filter, heatCounts(q.data)) }]
    return all.map((n) =>
      n.flag === 'basketable' ? { type: 'theme', key: `t-${n.id}`, n } : { type: 'watch', key: `w-${n.id}`, n },
    )
  }, [q.data, q.isPending, sort, filter])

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
      {q.data ? (
        <ThemeControls counts={heatCounts(q.data)} filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />
      ) : null}
      {q.data ? (
        <Muted testID="theme-count">
          {`${themeCountLabel(q.data, filter)}${isBundledThemes(q.data) ? ' · saved list, updating…' : ''}`}
        </Muted>
      ) : null}
      {q.isPending && q.failureCount > 0 ? <LiveLoading failures={q.failureCount} /> : null}
    </View>
  )

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <RowVisibilityContext.Provider value={visibility}>
        <FlashList
          data={rows}
          keyExtractor={themeRowKey}
          renderItem={renderItem}
          ListHeaderComponent={header}
          ListFooterComponent={q.data ? <CoinGeckoAttribution style={{ marginTop: 8 }} /> : null}
          contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
          keyboardShouldPersistTaps="handled"
          getItemType={themeRowType}
          {...LIST_TUNING}
          {...scroll}
          viewabilityConfig={visibility.viewabilityConfig}
          onViewableItemsChanged={visibility.onViewableItemsChanged}
        />
      </RowVisibilityContext.Provider>
    </SafeAreaView>
  )
}
