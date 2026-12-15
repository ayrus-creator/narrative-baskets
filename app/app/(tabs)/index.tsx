import { FlashList, type ListRenderItem } from '@shopify/flash-list'
import { router } from 'expo-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, RefreshControl, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BalanceCard } from '@/components/balance-card'
import { DemoBanner, DemoFeesNote, FaucetButton, TryInstantly } from '@/components/demo'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { ErrorBox } from '@/components/error-box'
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
import { Button, LiveLoading, styles } from '@/components/ui'
import { useFirstRun, Welcome } from '@/components/welcome'
import { useMode } from '@/components/mode-provider'
import { WalletButton } from '@/components/wallet-button'
import type { Narrative } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { timeAgo } from '@/lib/format'
import { useScrollPause } from '@/lib/scroll-activity'
import { isBundledThemes, prefetchTheme, useThemes } from '@/lib/theme-cache'
import { formingNote, sortedThemes, themeCountLabel } from '@/lib/themes'

const openBaskets = () => router.push('/baskets')
const openDebug = () => router.push('/debug')

/**
 * Home tab: "Your money" over the coin wheel, the buyable themes (by heat), then the Forming planets. A virtualized list: only the
 * cards near the screen are mounted, and the space and orbits hold still while it scrolls.
 */
const seenTheme = (n: Narrative) => prefetchTheme(n.id)

export default function HomeScreen() {
  const q = useThemes()
  const { isDemo } = useMode()
  const firstRun = useFirstRun()
  const scroll = useScrollPause()
  const entrance = useRef(entranceTracker()).current
  const [visibility] = useState(() => new RowVisibility(seenTheme))

  const rows = useMemo((): ThemeRow[] => {
    if (firstRun) return []
    if (!q.data) return q.isPending ? SKELETON_ROWS : []
    const d = q.data
    const out: ThemeRow[] = [
      {
        type: 'section',
        key: 's-planets',
        title: 'Planets you can orbit',
        right: isBundledThemes(d)
          ? 'saved list · updating…'
          : q.isFetching
            ? 'updating…'
            : `updated ${timeAgo(d.updatedAt)}`,
      },
      { type: 'note', key: 'n-count', text: themeCountLabel(d) },
    ]
    if (d.narratives.length === 0)
      out.push({ type: 'note', key: 'n-none', text: 'No planet has enough safe moons right now.' })
    const all = sortedThemes(d)
    for (const n of all) if (n.flag === 'basketable') out.push({ type: 'theme', key: `t-${n.id}`, n })
    out.push({ type: 'section', key: 's-watch', title: 'Forming planets' })
    out.push({ type: 'note', key: 'n-watch', text: formingNote(d.watchlist[0]?.needed) })
    if (d.watchlist.length === 0) out.push({ type: 'note', key: 'n-watch-none', text: 'No planets forming right now.' })
    for (const n of all) if (n.flag !== 'basketable') out.push({ type: 'watch', key: `w-${n.id}`, n })
    return out
  }, [firstRun, q.data, q.isPending, q.isFetching])

  const renderItem = useCallback<ListRenderItem<ThemeRow>>(
    ({ item }) => (
      <ThemeRowView row={item} enter={item.type === 'theme' || item.type === 'watch' ? entrance(item.key) : null} />
    ),
    [entrance],
  )

  const header = (
    <View style={{ gap: 14 }}>
      <View style={styles.between}>
        {/* Long-press the title for the wallet test screen (kept out of sight). */}
        <Pressable onLongPress={openDebug} delayLongPress={800} accessibilityLabel="Orbit">
          <Text style={[styles.title, { fontSize: 22 }]}>Orbit</Text>
        </Pressable>
        <WalletButton />
      </View>

      {firstRun ? (
        <Welcome />
      ) : (
        <>
          <BalanceCard onPress={openBaskets} />
          <DemoBanner />
          <TryInstantly />
          {isDemo ? (
            <View style={{ gap: 8 }}>
              <FaucetButton />
              <DemoFeesNote />
            </View>
          ) : null}
          {q.isPending && q.failureCount > 0 ? (
            <LiveLoading failures={q.failureCount} />
          ) : q.isError && !q.data ? (
            <ErrorBox error={plainError(q.error)}>
              <Button title="Try again" variant="secondary" onPress={() => void q.refetch()} />
            </ErrorBox>
          ) : null}
        </>
      )}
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
          ListFooterComponent={!firstRun && q.data ? <CoinGeckoAttribution style={{ marginTop: 8 }} /> : null}
          contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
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
