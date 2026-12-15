import { describe, expect, it } from 'vitest'
import type { Narrative } from '@/lib/api'
import { INTRO_MAX_MS, INTRO_MIN_MS, canSkipIntro, introEndMs } from '@/lib/intro'
import { bandOf, emptyBandNote, formingNote, heatCounts, moonsOf, sortedThemes, themeCountLabel } from '@/lib/themes'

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
  const t = (id: string, temperature: number, flag: Narrative['flag'] = 'basketable', extra: object = {}) =>
    ({
      id,
      name: id,
      flag,
      heat: {
        label: temperature >= 55 ? 'HOT' : temperature >= 30 ? 'WARM' : 'COOLING',
        score: temperature / 100,
        temperature,
      },
      solanaTokenCount: 5,
      gates: { passed: 3, failed: 0, topFailureReasons: [] },
      ...extra,
    }) as unknown as Narrative
  const coins = (n: number) => ({ basket: { tokens: Array.from({ length: n }, (_, i) => ({ symbol: `C${i}` })) } })
  const d = {
    narratives: [
      t('giant', 92, 'basketable', { categoryMarketCapUsd: 1e9, ...coins(4) }),
      t('sun', 60, 'basketable', { categoryMarketCapUsd: 5e10, ...coins(6) }),
      t('ember', 40, 'basketable', { categoryMarketCapUsd: 3e9, ...coins(3) }),
      t('rock', 10, 'basketable', { categoryMarketCapUsd: 2e8, ...coins(5) }),
    ],
    watchlist: [t('forming', 70, 'watchlist', { passingTokens: ['A', 'B'], categoryMarketCapUsd: 9e10 })],
  }

  it('filters by body band: giant stars 85+, suns 55-85, cooling stars 30-55, cold planets under 30', () => {
    expect(['giant', 'sun', 'ember', 'rock'].map((id) => bandOf(d.narratives.find((n) => n.id === id)!))).toEqual([
      'giant',
      'sun',
      'cooling',
      'cold',
    ])
    expect(sortedThemes(d, 'hottest', 'sun').map((n) => n.id)).toEqual(['sun', 'forming'])
    expect(heatCounts(d)).toEqual({ all: 5, giant: 1, sun: 2, cooling: 1, cold: 1 })
  })

  it('sorts hottest first, biggest theme or most moons, ready to launch ahead of Forming', () => {
    expect(sortedThemes(d).map((n) => n.id)).toEqual(['giant', 'sun', 'ember', 'rock', 'forming'])
    expect(sortedThemes(d, 'biggest').map((n) => n.id)).toEqual(['sun', 'ember', 'giant', 'rock', 'forming'])
    expect(sortedThemes(d, 'moons').map((n) => n.id)).toEqual(['sun', 'rock', 'giant', 'ember', 'forming'])
    expect(moonsOf(d.watchlist[0]!)).toBe(2)
  })

  it('labels the filtered count and explains an empty band, pointing to the nearest one with themes', () => {
    expect(themeCountLabel(d, 'sun')).toBe('2 suns · 1 ready to launch')
    expect(themeCountLabel(d, 'giant')).toBe('1 giant star · 1 ready to launch')
    const counts = { all: 3, giant: 0, sun: 2, cooling: 1, cold: 0 }
    expect(emptyBandNote('giant', counts)).toBe('No giant stars right now. The market is quiet; try Suns.')
    expect(emptyBandNote('cold', counts)).toBe(
      'No cold planets right now. Nothing is lagging far behind; try Cooling stars.',
    )
  })
})
