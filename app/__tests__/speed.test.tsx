import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SparkLine } from '@/components/charts'
import { ENTRANCE_ROWS, entranceTracker } from '@/components/theme-list'
import {
  BUNDLED_THEMES,
  NARRATIVES_KEY,
  hydrateThemes,
  isBundledThemes,
  resetThemeCache,
  useThemes,
} from '@/lib/theme-cache'
import { RESUME_MS } from '@/lib/scroll-activity'

vi.mock('expo-router', () => ({ router: { push: vi.fn() }, Stack: { Screen: () => null } }))

afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
  resetThemeCache()
  await AsyncStorage.clear()
})

const LIST = { updatedAt: '2026-12-15T00:00:00Z', universeUpdatedAt: '', basketUsd: 100, narratives: [], watchlist: [] }

describe('instant load', () => {
  it("opens with the phone's saved theme list, then refreshes it in the background", async () => {
    await AsyncStorage.setItem(
      'narrative-baskets:narratives:v1',
      JSON.stringify({ at: Date.now() - 60_000, data: LIST }),
    )
    const qc = new QueryClient()
    await hydrateThemes(qc)
    expect(qc.getQueryData(NARRATIVES_KEY)).toEqual(LIST)
    // The saved copy is stale, so the screen still asks the server (in the background).
    let asked = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).includes('/narratives?lite=1')) asked++
      return new Response(JSON.stringify({ ...LIST, updatedAt: '2026-12-15T01:00:00Z' }))
    })
    const seen: (string | undefined)[] = []
    function Probe() {
      seen.push(useThemes().data?.updatedAt)
      return null
    }
    await render(
      <QueryClientProvider client={qc}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(seen[0]).toBe(LIST.updatedAt)
    await waitFor(() => expect(asked).toBe(1))
    await waitFor(() => expect(seen[seen.length - 1]).toBe('2026-12-15T01:00:00Z'))
  })

  it('ignores a saved list older than a week (falls back to the bundled list)', async () => {
    await AsyncStorage.setItem(
      'narrative-baskets:narratives:v1',
      JSON.stringify({ at: Date.now() - 8 * 86_400_000, data: LIST }),
    )
    const qc = new QueryClient()
    await hydrateThemes(qc, null as never)
    expect(qc.getQueryData(NARRATIVES_KEY)).toBeUndefined()
  })

  it('first launch with no saved list: the bundled list shows at once, then live data replaces it', async () => {
    const qc = new QueryClient()
    await hydrateThemes(qc)
    const first = qc.getQueryData<typeof LIST>(NARRATIVES_KEY)!
    expect(isBundledThemes(first as never)).toBe(true)
    expect(BUNDLED_THEMES.data.narratives.length + BUNDLED_THEMES.data.watchlist.length).toBeGreaterThan(0)
    expect(qc.getQueryState(NARRATIVES_KEY)?.dataUpdatedAt).toBe(BUNDLED_THEMES.at)
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ...LIST, updatedAt: 'live' })))
    function Probe() {
      const q = useThemes()
      return q.data ? <Text>{isBundledThemes(q.data) ? 'bundled' : q.data.updatedAt}</Text> : null
    }
    const s = await render(
      <QueryClientProvider client={qc}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(s.getByText('bundled')).toBeTruthy()
    await waitFor(() => expect(s.getByText('live')).toBeTruthy())
    // The bundled list is never saved as the phone's own copy; the live one is.
    const saved = JSON.parse((await AsyncStorage.getItem('narrative-baskets:narratives:v1'))!)
    expect(saved.data.updatedAt).toBe('live')
  })
})

describe('smooth lists', () => {
  it('only the first screen of cards slides in; rows seen while scrolling never animate', () => {
    const enter = entranceTracker()
    const got = Array.from({ length: 8 }, (_, i) => enter(`r${i}`))
    expect(got.filter((x) => x != null)).toHaveLength(ENTRANCE_ROWS)
    expect(got.slice(ENTRANCE_ROWS).every((x) => x == null)).toBe(true)
  })

  it('cards resume 600 ms after a scroll stops', () => {
    expect(RESUME_MS).toBe(600)
  })

  it('draws the server-made sparkline without a request', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const s = await render(<SparkLine spark={{ v: [0, 0.5, 1], change: 0.12 }} />)
    expect(s.getByTestId('spark')).toBeTruthy()
    expect(s.getByText(/12\.0%/)).toBeTruthy()
    expect(fetcher).not.toHaveBeenCalled()
  })
})
