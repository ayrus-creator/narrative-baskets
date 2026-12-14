import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { useEffect, useMemo } from 'react'
import { AppState, Platform } from 'react-native'
import { useMode } from '@/components/mode-provider'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
import {
  checkRequest,
  guardianWarnings,
  loadPurchases,
  newWarnings,
  priceMap,
  seenWarningsKey,
  sortPurchases,
} from '@/lib/purchases'

/**
 * Demo book: the wallet's purchases (on the phone), its devnet holdings (valued at mainnet prices), and the
 * guardian's re-check of every held coin and theme against the latest snapshot.
 */
export function useDemoBook() {
  const { isDemo } = useMode()
  const { account } = useWallet()
  const owner = account?.address
  const on = !!owner && isDemo
  const purchases = useQuery({
    queryKey: ['demo-purchases', owner],
    queryFn: async () => sortPurchases(await loadPurchases(AsyncStorage, owner!)),
    enabled: on,
  })
  const portfolio = useQuery({
    queryKey: ['demo-portfolio', owner],
    queryFn: () => api.demoPortfolio(owner!),
    enabled: on,
    refetchInterval: 60_000,
  })
  const req = useMemo(
    () => checkRequest(purchases.data ?? [], portfolio.data?.holdings ?? []),
    [purchases.data, portfolio.data],
  )
  const check = useQuery({
    queryKey: ['demo-check', req],
    queryFn: () => api.demoCheck(req),
    enabled: on && purchases.isSuccess && (req.mints.length > 0 || req.categoryIds.length > 0),
    refetchInterval: 5 * 60_000,
  })
  const prices = useMemo(() => priceMap(check.data, portfolio.data?.holdings), [check.data, portfolio.data])
  const warnings = useMemo(
    () =>
      guardianWarnings(
        (purchases.data ?? []).filter((p) => !p.cashedOut),
        check.data,
      ),
    [purchases.data, check.data],
  )
  return { owner, on, purchases, portfolio, check, prices, warnings }
}

// Warnings are sent while the app is open: show them anyway.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
})

let channelReady: Promise<unknown> | null = null
async function notify(title: string, body: string) {
  if (Platform.OS === 'android') {
    channelReady ??= Notifications.setNotificationChannelAsync('guardian', {
      name: 'Basket warnings',
      importance: AndroidImportance.DEFAULT,
    })
    await channelReady
  }
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted && (await Notifications.requestPermissionsAsync()).granted !== true) return
  await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: null })
}

/**
 * Mounted once (app/_layout): when the app opens or comes back to the foreground in Demo mode, re-checks the
 * held baskets and sends one local notification per warning it hasn't shown before.
 */
export function GuardianNotifier() {
  const { owner, warnings, check } = useDemoBook()
  const queryClient = useQueryClient()

  // Back in the foreground: re-check now.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void queryClient.invalidateQueries({ queryKey: ['demo-check'] })
    })
    return () => sub.remove()
  }, [queryClient])

  useEffect(() => {
    if (!owner || !check.data) return
    let stop = false
    void (async () => {
      const key = seenWarningsKey(owner)
      const seen = JSON.parse((await AsyncStorage.getItem(key).catch(() => null)) ?? '[]') as string[]
      const { fresh, seen: next } = newWarnings(warnings, Array.isArray(seen) ? seen : [])
      if (stop) return
      await AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined)
      if (fresh.length === 0) return
      const title = fresh.length === 1 ? 'Basket warning' : `${fresh.length} basket warnings`
      await notify(title, fresh.map((w) => w.text).join('\n')).catch(() => undefined)
    })()
    return () => {
      stop = true
    }
  }, [owner, check.data, warnings])

  return null
}
