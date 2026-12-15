import type { Narrative, NarrativesResponse } from '@/lib/api'
import { BANDS, temperatureOf } from '@/lib/heat-body'

/** Explore's filters: the body bands of the one heat scale (see lib/heat-body). */
export type HeatFilter = 'all' | 'giant' | 'sun' | 'cooling' | 'cold'
export type ThemeSort = 'hottest' | 'biggest' | 'moons'

export const HEAT_FILTERS: { id: HeatFilter; label: string; one: string }[] = [
  { id: 'all', label: 'All', one: 'theme' },
  { id: 'giant', label: 'Giant stars', one: 'giant star' },
  { id: 'sun', label: 'Suns', one: 'sun' },
  { id: 'cooling', label: 'Cooling stars', one: 'cooling star' },
  { id: 'cold', label: 'Cold planets', one: 'cold planet' },
]
export const THEME_SORTS: { id: ThemeSort; label: string }[] = [
  { id: 'hottest', label: 'Hottest first' },
  { id: 'biggest', label: 'Biggest theme' },
  { id: 'moons', label: 'Most moons' },
]

const heatOf = (n: Narrative) => temperatureOf(n.heat.temperature, n.heat.label)

/** A theme's body band: giant star 85+, sun 55-85, cooling star 30-55, cold planet under 30. */
export function bandOf(n: Narrative): Exclude<HeatFilter, 'all'> {
  const t = heatOf(n)
  return t >= BANDS.giant ? 'giant' : t >= BANDS.hot ? 'sun' : t >= BANDS.warm ? 'cooling' : 'cold'
}

/** Moons: the orbit's coins, or a Forming planet's safe coins so far. */
export const moonsOf = (n: Narrative) => n.basket?.tokens.length ?? n.passingTokens?.length ?? 0

const ORDER: Record<ThemeSort, (a: Narrative, b: Narrative) => number> = {
  hottest: (a, b) => heatOf(b) - heatOf(a) || b.heat.score - a.heat.score,
  biggest: (a, b) => (b.categoryMarketCapUsd ?? 0) - (a.categoryMarketCapUsd ?? 0) || heatOf(b) - heatOf(a),
  moons: (a, b) => moonsOf(b) - moonsOf(a) || heatOf(b) - heatOf(a),
}

type Lists = Pick<NarrativesResponse, 'narratives' | 'watchlist'>
const inBand = (filter: HeatFilter) => (n: Narrative) => filter === 'all' || bandOf(n) === filter

/**
 * Every theme to show: ready to launch first, then Forming planets (1–2 safe coins), each group in `sort` order
 * (hottest first by default), keeping only `filter`'s body band.
 */
export function sortedThemes(d: Lists, sort: ThemeSort = 'hottest', filter: HeatFilter = 'all'): Narrative[] {
  const keep = inBand(filter)
  const by = ORDER[sort]
  return [...d.narratives.filter(keep).sort(by), ...d.watchlist.filter(keep).sort(by)]
}

/** How many themes are in each body band (for the chips). */
export function heatCounts(d: Lists): Record<HeatFilter, number> {
  const all = [...d.narratives, ...d.watchlist]
  const c: Record<HeatFilter, number> = { all: all.length, giant: 0, sun: 0, cooling: 0, cold: 0 }
  for (const n of all) c[bandOf(n)]++
  return c
}

/** "14 themes · 9 ready to launch", or "2 suns · 1 ready to launch" when filtered. */
export function themeCountLabel(d: Lists, filter: HeatFilter = 'all'): string {
  const keep = inBand(filter)
  const ready = d.narratives.filter(keep).length
  const total = ready + d.watchlist.filter(keep).length
  const f = HEAT_FILTERS.find((x) => x.id === filter)!
  const what = total === 1 ? f.one : filter === 'all' ? 'themes' : f.label.toLowerCase()
  return `${total} ${what} · ${ready} ready to launch`
}

const EMPTY_WHY: Record<Exclude<HeatFilter, 'all'>, string> = {
  giant: 'No giant stars right now. The market is quiet',
  sun: 'No suns right now. Nothing is beating the market by much',
  cooling: 'No cooling stars right now',
  cold: 'No cold planets right now. Nothing is lagging far behind',
}

/** An empty band: says so plainly and points to the nearest band that has themes. */
export function emptyBandNote(filter: HeatFilter, counts: Record<HeatFilter, number>): string {
  if (filter === 'all') return 'No planets right now.'
  const order: Exclude<HeatFilter, 'all'>[] = ['giant', 'sun', 'cooling', 'cold']
  const i = order.indexOf(filter)
  const near = [...order]
    .sort((a, b) => Math.abs(order.indexOf(a) - i) - Math.abs(order.indexOf(b) - i))
    .find((b) => b !== filter && counts[b] > 0)
  const label = near ? HEAT_FILTERS.find((x) => x.id === near)!.label : 'All'
  return `${EMPTY_WHY[filter]}; try ${label}.`
}

/** The Forming note: why these planets can't be launched yet. */
export const formingNote = (needed = 3) =>
  `Still forming: only 1–2 coins pass every safety check so far, and an orbit needs ${needed}. You can look at their coins and charts, but not launch yet.`
