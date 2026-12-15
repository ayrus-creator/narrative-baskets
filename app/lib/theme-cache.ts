import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, useQuery } from '@tanstack/react-query'
import { api, type NarrativesResponse } from '@/lib/api'
import { retryDelay, retryTransient } from '@/lib/errors'
import bundled from '@/assets/themes-fallback.json'

/** The app's one query client (shared so lists can prefetch theme screens outside React). */
export const queryClient = new QueryClient({
  // A sleeping server or a dropped connection is retried quietly; screens show "Loading live market data…".
  defaultOptions: { queries: { retry: retryTransient, retryDelay } },
})

export const NARRATIVES_KEY = ['narratives'] as const
const STORE_KEY = 'narrative-baskets:narratives:v1'
/** The phone's copy is shown instantly up to this old (older: wait for the server). */
const MAX_AGE_MS = 7 * 24 * 3_600_000

/**
 * The last theme list, saved on the phone: on open it is shown at once, then refreshed in the background. Loaded
 * once per launch, before the first screen (bounded by HYDRATE_WAIT_MS so a slow disk never blocks the app).
 */
export const HYDRATE_WAIT_MS = 400

/**
 * A recent theme list bundled into the app (assets/themes-fallback.json, made by `npm run snapshot:themes` before
 * a build): shown on a first launch with no saved list, so the app never opens empty while the server is still
 * preparing. It is replaced by live data as soon as the server answers, and never saved as the phone's own copy.
 */
export const BUNDLED_THEMES = bundled as unknown as { at: number; data: NarrativesResponse }
export const isBundledThemes = (d: NarrativesResponse | undefined) => !!d && d === BUNDLED_THEMES.data

let hydrating: Promise<void> | null = null
export function hydrateThemes(client: QueryClient = queryClient, fallback = BUNDLED_THEMES): Promise<void> {
  hydrating ??= AsyncStorage.getItem(STORE_KEY)
    .then((raw) => {
      if (client.getQueryData(NARRATIVES_KEY)) return
      const saved = raw ? (JSON.parse(raw) as { at: number; data: NarrativesResponse }) : null
      if (saved && Date.now() - saved.at <= MAX_AGE_MS) {
        client.setQueryData(NARRATIVES_KEY, saved.data, { updatedAt: saved.at })
      } else if (fallback?.data?.narratives) {
        client.setQueryData(NARRATIVES_KEY, fallback.data, { updatedAt: fallback.at })
      }
    })
    .catch(() => undefined)
  return hydrating
}

/** Tests. */
export function resetThemeCache() {
  hydrating = null
}

function save(data: NarrativesResponse) {
  void AsyncStorage.setItem(STORE_KEY, JSON.stringify({ at: Date.now(), data })).catch(() => undefined)
}

/** The theme list: the phone's copy at once (if any), fresh from the server in the background every 5 min. */
export function useThemes() {
  return useQuery({
    queryKey: NARRATIVES_KEY,
    queryFn: async () => {
      const d = await api.narratives()
      save(d)
      return d
    },
    refetchInterval: 5 * 60_000,
  })
}

/** Starts loading a theme screen's data (a card came into view or is being pressed); a no-op when fresh. */
export function prefetchTheme(id: string, client: QueryClient = queryClient) {
  void client.prefetchQuery({ queryKey: ['basket', id], queryFn: () => api.basket(id), staleTime: 60_000 })
}
