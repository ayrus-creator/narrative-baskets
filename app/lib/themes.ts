import type { HeatLabel, Narrative, NarrativesResponse } from '@/lib/api'
import { temperatureOf } from '@/lib/heat-body'

export type HeatFilter = 'all' | HeatLabel
export type ThemeSort = 'hottest' | 'coolest' | 'name'

export const HEAT_FILTERS: { id: HeatFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'HOT', label: 'Rising' },
  { id: 'WARM', label: 'Steady' },
  { id: 'COOLING', label: 'Fading' },
]
export const THEME_SORTS: { id: ThemeSort; label: string }[] = [
  { id: 'hottest', label: 'Hottest' },
  { id: 'coolest', label: 'Coolest' },
  { id: 'name', label: 'A–Z' },
]

const heatOf = (n: Narrative) => temperatureOf(n.heat.temperature, n.heat.label)
const ORDER: Record<ThemeSort, (a: Narrative, b: Narrative) => number> = {
  hottest: (a, b) => heatOf(b) - heatOf(a) || b.heat.score - a.heat.score,
  coolest: (a, b) => heatOf(a) - heatOf(b) || a.heat.score - b.heat.score,
  name: (a, b) => a.name.localeCompare(b.name),
}

/**
 * Every theme to show: ready to launch first, then Forming planets (1–2 safe coins), each group in `sort` order
 * (hottest first by default), keeping only `filter`'s heat band.
 */
export function sortedThemes(
  d: Pick<NarrativesResponse, 'narratives' | 'watchlist'>,
  sort: ThemeSort = 'hottest',
  filter: HeatFilter = 'all',
): Narrative[] {
  const keep = (n: Narrative) => filter === 'all' || n.heat.label === filter
  const by = ORDER[sort]
  return [...d.narratives.filter(keep).sort(by), ...d.watchlist.filter(keep).sort(by)]
}

/** How many themes fall in each heat band (for the filter chips). */
export function heatCounts(d: Pick<NarrativesResponse, 'narratives' | 'watchlist'>): Record<HeatFilter, number> {
  const all = [...d.narratives, ...d.watchlist]
  const c = { all: all.length, HOT: 0, WARM: 0, COOLING: 0 }
  for (const n of all) c[n.heat.label]++
  return c
}

/** "14 themes · 9 ready to launch" (or "5 Rising themes · 3 ready to launch" when filtered). */
export function themeCountLabel(
  d: Pick<NarrativesResponse, 'narratives' | 'watchlist'>,
  filter: HeatFilter = 'all',
): string {
  const keep = (n: Narrative) => filter === 'all' || n.heat.label === filter
  const ready = d.narratives.filter(keep).length
  const total = ready + d.watchlist.filter(keep).length
  const band = HEAT_FILTERS.find((f) => f.id === filter)
  const what = `${filter === 'all' ? '' : `${band?.label} `}${total === 1 ? 'theme' : 'themes'}`
  return `${total} ${what} · ${ready} ready to launch`
}

/** The Forming note: why these planets can't be launched yet. */
export const formingNote = (needed = 3) =>
  `Still forming: only 1–2 coins pass every safety check so far, and an orbit needs ${needed}. You can look at their coins and charts, but not launch yet.`
