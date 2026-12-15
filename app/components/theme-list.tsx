import { memo, type ReactElement } from 'react'
import { Platform } from 'react-native'
import { Stagger } from '@/components/motion'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { Muted, SectionTitle } from '@/components/ui'
import type { Narrative } from '@/lib/api'

/**
 * Rows of a themes list (Home, Explore) for a FlatList: section titles, notes and theme cards. Cards vary in
 * height, so there is no getItemLayout; virtualization keeps only ~5 screens of cards mounted, so the orbits of
 * cards far off screen don't run at all.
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
  maxToRenderPerBatch: 3,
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
