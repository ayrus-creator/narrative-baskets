import type { Narrative, NarrativesResponse } from '@/lib/api'

/** Every theme to show: buyable planets first by heat, then Forming planets (1–2 safe coins) by heat. */
export function sortedThemes(d: Pick<NarrativesResponse, 'narratives' | 'watchlist'>): Narrative[] {
  const byHeat = (a: Narrative, b: Narrative) => b.heat.score - a.heat.score
  return [...[...d.narratives].sort(byHeat), ...[...d.watchlist].sort(byHeat)]
}

/** "14 themes · 9 ready to launch". */
export function themeCountLabel(d: Pick<NarrativesResponse, 'narratives' | 'watchlist'>): string {
  const total = d.narratives.length + d.watchlist.length
  return `${total} ${total === 1 ? 'theme' : 'themes'} · ${d.narratives.length} ready to launch`
}

/** The Forming note: why these planets can't be launched yet. */
export const formingNote = (needed = 3) =>
  `Still forming: only 1–2 coins pass every safety check so far, and an orbit needs ${needed}. You can look at their coins and charts, but not launch yet.`
