import { createContext, memo, useContext, useSyncExternalStore, type ReactElement } from 'react'
import { Platform, type ListViewToken as ViewToken } from 'react-native'
import { Stagger } from '@/components/motion'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { Muted, SectionTitle } from '@/components/ui'
import type { Narrative } from '@/lib/api'

/**
 * Rows of a themes list (Home, Explore) for a FlatList: section titles, notes and theme cards. Cards vary in
 * height (a sparkline, one or two lines of reasons, a wrapping name), so there is no getItemLayout: a fixed
 * height would cut or gap them. Virtualization keeps ~5 screens of rows mounted, and of those only the cards
 * on screen animate (see RowVisibility).
 */
export type ThemeRow =
  | { type: 'section'; key: string; title: string; right?: string }
  | { type: 'note'; key: string; text: string }
  | { type: 'theme'; key: string; n: Narrative }
  | { type: 'watch'; key: string; n: Narrative }

/** FlatList settings for long, heavy rows on low-end phones. */
export const LIST_TUNING = {
  // Detaching off-screen rows helps on Android; on iOS it can blank rows.
  removeClippedSubviews: Platform.OS === 'android',
  windowSize: 5,
  // Rows, not cards: the first screen is a section title, a card or two and the notes.
  initialNumToRender: 6,
  maxToRenderPerBatch: 6,
  updateCellsBatchingPeriod: 50,
} as const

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
      body = <ThemeCard n={row.n} />
      break
    case 'watch':
      body = <WatchCard n={row.n} />
      break
  }
  return enter == null ? body : <Stagger index={enter}>{body}</Stagger>
})

/** Hands out each row's entrance once: the stagger index the first time a key is seen, then null. */
export function entranceTracker() {
  const seen = new Set<string>()
  let i = 0
  return (key: string): number | null => {
    if (seen.has(key)) return null
    seen.add(key)
    return i++
  }
}

/**
 * Which rows of a list are on screen, from FlatList's onViewableItemsChanged; cards subscribe to their own key so
 * only the cards that change visibility re-render. Until the first report, every card counts as visible.
 */
export class RowVisibility {
  private visible: Set<string> | null = null
  private listeners = new Set<() => void>()
  readonly viewabilityConfig = { itemVisiblePercentThreshold: 1, minimumViewTime: 120 }
  readonly onViewableItemsChanged = ({ viewableItems }: { viewableItems: ViewToken[] }) => {
    this.visible = new Set(viewableItems.map((v) => String(v.key)))
    this.listeners.forEach((l) => l())
  }
  isVisible = (key: string) => this.visible == null || this.visible.has(key)
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
}

export const RowVisibilityContext = createContext<RowVisibility | null>(null)

/** Is this list row on screen (true outside a list, or before the list's first report). */
export function useRowVisible(key?: string): boolean {
  const v = useContext(RowVisibilityContext)
  return useSyncExternalStore(
    v?.subscribe ?? noopSubscribe,
    () => (v && key ? v.isVisible(key) : true),
    () => true,
  )
}
const noopSubscribe = () => () => undefined
