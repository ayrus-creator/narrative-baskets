import AsyncStorage from '@react-native-async-storage/async-storage'

/** Coins the user opened from search, newest first, kept on the phone (AsyncStorage). */
export interface RecentCoin {
  id: string
  name: string
  symbol: string
  thumb: string | null
}

export const RECENT_KEY = 'recent-coin-searches'
export const MAX_RECENT = 8

export async function loadRecent(): Promise<RecentCoin[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list)
      ? list.filter((x): x is RecentCoin => !!x && typeof x.id === 'string').slice(0, MAX_RECENT)
      : []
  } catch {
    return []
  }
}

/** Puts `coin` first (no duplicates), keeps the newest MAX_RECENT; returns the new list. */
export async function addRecent(coin: RecentCoin): Promise<RecentCoin[]> {
  const next = [coin, ...(await loadRecent()).filter((c) => c.id !== coin.id)].slice(0, MAX_RECENT)
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => undefined)
  return next
}

export async function clearRecent(): Promise<void> {
  await AsyncStorage.removeItem(RECENT_KEY).catch(() => undefined)
}
