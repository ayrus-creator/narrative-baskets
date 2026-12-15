import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery } from '@tanstack/react-query'
import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { Currency, getDisplay, isCurrency, rateFor, setDisplay } from '@/lib/money'

export const SETTINGS_KEY = 'narrative-baskets:settings:v1'

export interface StoredSettings {
  currency: Currency
  hidden: boolean
  /** The Sunday weekly digest notification (on unless switched off). */
  digest?: boolean
  /** The last exchange rates seen (units per USD), for offline use and the home-screen widget. */
  rates?: Record<string, number>
}

export async function loadSettings(): Promise<StoredSettings> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY)) ?? 'null') as Partial<StoredSettings> | null
    return {
      currency: isCurrency(v?.currency) ? v.currency : 'usd',
      hidden: v?.hidden === true,
      digest: v?.digest !== false,
      rates: v?.rates && typeof v.rates === 'object' ? v.rates : undefined,
    }
  } catch {
    return { currency: 'usd', hidden: false, digest: true }
  }
}

export interface SettingsValue {
  currency: Currency
  /** null while the rate for a non-USD currency is unknown (values then show in USD). */
  rate: number | null
  hidden: boolean
  /** The weekly digest is on. */
  digest: boolean
  setCurrency: (c: Currency) => void
  toggleHidden: () => void
  setDigest: (on: boolean) => void
}

const SettingsContext = createContext<SettingsValue>({
  currency: 'usd',
  rate: 1,
  hidden: false,
  digest: true,
  setCurrency: () => {},
  toggleHidden: () => {},
  setDigest: () => {},
})

/** Read it in every component that shows money, so a change re-renders it. */
export const useSettings = () => useContext(SettingsContext)

export function SettingsProvider({ children }: PropsWithChildren) {
  const [s, setS] = useState<StoredSettings>({ currency: 'usd', hidden: false, digest: true })
  useEffect(() => {
    void loadSettings().then(setS)
  }, [])
  const fx = useQuery({
    queryKey: ['fx'],
    // Keep the last rates for offline use and for the widget.
    queryFn: async () => {
      const fx = await api.fx()
      const stored = await loadSettings()
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...stored, rates: fx.rates })).catch(() => undefined)
      return fx
    },
    enabled: s.currency !== 'usd',
    staleTime: 60 * 60_000,
  })
  const rates = fx.data?.rates ?? s.rates
  const rate = rateFor(s.currency, rates)

  // Formatting (lib/money.ts) reads module state: set it before children render.
  const display = { currency: rate == null ? 'usd' : s.currency, rate: rate ?? 1, hidden: s.hidden } as const
  const cur = getDisplay()
  if (cur.currency !== display.currency || cur.rate !== display.rate || cur.hidden !== display.hidden)
    setDisplay(display)

  const value = useMemo<SettingsValue>(() => {
    const save = (next: StoredSettings) => {
      setS(next)
      void AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => undefined)
    }
    return {
      currency: s.currency,
      rate,
      hidden: s.hidden,
      digest: s.digest !== false,
      setCurrency: (currency) => save({ ...s, rates, currency }),
      toggleHidden: () => save({ ...s, rates, hidden: !s.hidden }),
      setDigest: (digest) => save({ ...s, rates, digest }),
    }
  }, [s, rates, rate])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
