import { createContext, memo, useContext, useSyncExternalStore, type ReactElement } from 'react'
import type { ViewToken } from '@shopify/flash-list'
import { Stagger } from '@/components/motion'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { View } from 'react-native'
import { Card, Muted, SectionTitle } from '@/components/ui'
import type { Narrative } from '@/lib/api'
import { isLowEnd } from '@/lib/device'

/**
 * Rows of a themes list (Home, Explore) for a FlashList (recycled rows, JS only): section titles, notes and theme
 * cards. Cards are still frames while a list moves; once it has rested 600 ms, only the 1-2 cards fully on screen
 * animate (see RowVisibility). The full planet show plays on the theme screen.
 */
export type ThemeRow =
  | { type: 'section'; key: string; title: string; right?: string }
  | { type: 'note'; key: string; text: string }
  | { type: 'theme'; key: string; n: Narrative }
  | { type: 'watch'; key: string; n: Narrative }
  /** First launch only (no saved list yet): a still placeholder card. */
  | { type: 'skeleton'; key: string }

/** FlashList settings: draw about a screen ahead, no more (cards are heavy on low-end phones). */
export const LIST_TUNING = { drawDistance: 500 } as const

/** Row types, so FlashList recycles a card into a card and a title into a title. */
export const themeRowType = (r: ThemeRow) => r.type

export const themeRowKey = (r: ThemeRow) => r.key

/** One row. Cards slide in once, the first time they appear; rows re-mounted by scrolling back don't animate. */
export const ThemeRowView = memo(function ThemeRowView({ row, enter }: { row: ThemeRow; enter: number | null }) {
  let body: ReactElement
  switch (row.type) {
    case 'section':
      body = <SectionTitle right={row.right ? <Muted>{row.right}</Muted> : undefined}>{row.title}</SectionTitle>
      break
    case 'note':
      body = <Muted>{row.text}</Muted>
      break
    case 'theme':
      body = <ThemeCard n={row.n} rowKey={row.key} />
      break
    case 'watch':
      body = <WatchCard n={row.n} rowKey={row.key} />
      break
    case 'skeleton':
      body = <SkeletonCard />
      break
  }
  // FlashList has no gap: each row carries its own spacing.
  return <View style={ROW}>{enter == null ? body : <Stagger index={enter}>{body}</Stagger>}</View>
})

/** Only the first screen of cards slides in; rows that appear while scrolling never animate. */
export const ENTRANCE_ROWS = 4

/** Hands out each row's entrance once: the stagger index for the first ENTRANCE_ROWS keys seen, then null. */
export function entranceTracker() {
  const seen = new Set<string>()
  let i = 0
  return (key: string): number | null => {
    if (seen.has(key) || i >= ENTRANCE_ROWS) return null
    seen.add(key)
    return i++
  }
}

/** How many cards may animate at once in a list (every card on screen; fewer on a low-end phone). */
export const MAX_ANIMATED_CARDS = isLowEnd() ? 2 : 3

/**
 * Which cards of a list may animate: the first MAX_ANIMATED_CARDS cards on screen (FlashList viewability), and
 * they keep animating while the list scrolls. Cards scrolled off screen pause (a still frame). Cards subscribe to
 * their own key, so only cards that change re-render.
 */
export class RowVisibility {
  /** `onSeen`: each theme row that comes into view (the theme screen's data is prefetched). */
  constructor(private readonly onSeen?: (n: Narrative) => void) {}
  private active = new Set<string>()
  private listeners = new Set<() => void>()
  // A card starts as soon as a third of it is on screen and stops once it's mostly gone: nothing freezes mid-scroll.
  readonly viewabilityConfig = { itemVisiblePercentThreshold: 35, minimumViewTime: 0 }
  readonly onViewableItemsChanged = ({ viewableItems }: { viewableItems: ViewToken<ThemeRow | undefined>[] }) => {
    const cards = viewableItems.filter((v) => v.isViewable && (v.item?.type === 'theme' || v.item?.type === 'watch'))
    for (const v of cards) if (v.item?.type === 'theme') this.onSeen?.(v.item.n)
    const keys = cards.slice(0, MAX_ANIMATED_CARDS).map((v) => String(v.key))
    if (keys.length === this.active.size && keys.every((k) => this.active.has(k))) return
    this.active = new Set(keys)
    this.listeners.forEach((l) => l())
  }
  isActive = (key: string) => this.active.has(key)
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
}

export const RowVisibilityContext = createContext<RowVisibility | null>(null)

/** May this list card animate? Outside a list (no context): yes. */
export function useRowActive(key?: string): boolean {
  const v = useContext(RowVisibilityContext)
  return useSyncExternalStore(
    v?.subscribe ?? noopSubscribe,
    () => (v && key ? v.isActive(key) : !v),
    () => !v,
  )
}
const noopSubscribe = () => () => undefined

const ROW = { paddingBottom: 14 } as const

/** A still placeholder card for the very first launch (no saved theme list yet). */
const SkeletonCard = memo(function SkeletonCard() {
  return (
    <Card>
      <View testID="skeleton-card" style={{ gap: 12 }}>
        <View style={{ height: 18, width: '45%', borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        <View style={{ height: 150, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)' }} />
        <View style={{ height: 12, width: '70%', borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.06)' }} />
      </View>
    </Card>
  )
})

export const SKELETON_ROWS: ThemeRow[] = [
  { type: 'skeleton', key: 'k-1' },
  { type: 'skeleton', key: 'k-2' },
]
