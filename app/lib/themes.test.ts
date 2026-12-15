import { describe, expect, it } from 'vitest'
import type { Narrative } from '@/lib/api'
import { INTRO_MAX_MS, INTRO_MIN_MS, canSkipIntro, introEndMs } from '@/lib/intro'
import { formingNote, heatCounts, sortedThemes, themeCountLabel } from '@/lib/themes'

const theme = (id: string, score: number, flag: Narrative['flag'] = 'basketable') =>
  ({
    id,
    name: id,
    flag,
    heat: { label: 'WARM', score },
    solanaTokenCount: 5,
    gates: { passed: 3, failed: 2, topFailureReasons: [] },
  }) as unknown as Narrative

describe('themes on Home and Explore', () => {
  const d = {
    narratives: [theme('a', 0.2), theme('b', 0.9), theme('c', 0.5)],
    watchlist: [theme('f1', 0.95, 'watchlist'), theme('f2', 0.1, 'watchlist')],
  }

  it('buyable planets first by heat, then Forming by heat', () => {
    expect(sortedThemes(d).map((n) => n.id)).toEqual(['b', 'c', 'a', 'f1', 'f2'])
  })

  it('counts them: "14 themes · 9 ready to launch"', () => {
    expect(themeCountLabel(d)).toBe('5 themes · 3 ready to launch')
    expect(themeCountLabel({ narratives: [], watchlist: [theme('x', 1, 'watchlist')] })).toBe(
      '1 theme · 0 ready to launch',
    )
  })

  it('says plainly why Forming planets cannot launch', () => {
    expect(formingNote(3)).toMatch(/only 1–2 coins pass every safety check so far, and an orbit needs 3/)
    expect(formingNote()).toMatch(/not launch yet/)
  })
})

describe('cold-start intro timing', () => {
  it('at least 3 s, at most 5 s, otherwise as soon as the data is ready', () => {
    expect(introEndMs(200)).toBe(INTRO_MIN_MS)
    expect(introEndMs(3_800)).toBe(3_800)
    expect(introEndMs(9_000)).toBe(INTRO_MAX_MS)
    expect(introEndMs(null)).toBe(INTRO_MAX_MS)
    expect([INTRO_MIN_MS, INTRO_MAX_MS]).toEqual([3_000, 5_000])
  })

  it('a tap skips only after 1 s', () => {
    expect(canSkipIntro(400)).toBe(false)
    expect(canSkipIntro(1_000)).toBe(true)
  })
})

describe('Explore filter and sort', () => {
  const t = (
    id: string,
    label: 'HOT' | 'WARM' | 'COOLING',
    temperature: number,
    flag: Narrative['flag'] = 'basketable',
  ) =>
    ({
      id,
      name: id,
      flag,
      heat: { label, score: temperature / 100, temperature },
      solanaTokenCount: 5,
      gates: { passed: 3, failed: 0, topFailureReasons: [] },
    }) as unknown as Narrative
  const d = {
    narratives: [t('beta', 'WARM', 40), t('alpha', 'HOT', 90), t('gamma', 'COOLING', 10)],
    watchlist: [t('zeta', 'HOT', 70, 'watchlist'), t('eta', 'COOLING', 20, 'watchlist')],
  }

  it('filters by heat band, ready to launch always ahead of Forming', () => {
    expect(sortedThemes(d, 'hottest', 'HOT').map((n) => n.id)).toEqual(['alpha', 'zeta'])
    expect(sortedThemes(d, 'hottest', 'COOLING').map((n) => n.id)).toEqual(['gamma', 'eta'])
  })

  it('sorts hottest, coolest or A–Z within each group', () => {
    expect(sortedThemes(d, 'hottest').map((n) => n.id)).toEqual(['alpha', 'beta', 'gamma', 'zeta', 'eta'])
    expect(sortedThemes(d, 'coolest').map((n) => n.id)).toEqual(['gamma', 'beta', 'alpha', 'eta', 'zeta'])
    expect(sortedThemes(d, 'name').map((n) => n.id)).toEqual(['alpha', 'beta', 'gamma', 'eta', 'zeta'])
  })

  it('counts each band for the chips and labels the filtered count', () => {
    expect(heatCounts(d)).toEqual({ all: 5, HOT: 2, WARM: 1, COOLING: 2 })
    expect(themeCountLabel(d, 'HOT')).toBe('2 Rising themes · 1 ready to launch')
    expect(themeCountLabel(d, 'WARM')).toBe('1 Steady theme · 1 ready to launch')
  })
})
