import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import { useMode } from '@/components/mode-provider'
import { useWallet } from '@/components/wallet-provider'
import { api } from '@/lib/api'
import { base64ToBytes } from '@/lib/format'
import {
  BalanceRead,
  checkRequest,
  guardianWarnings,
  loadPurchases,
  newWarnings,
  openPurchases,
  priceMap,
  Purchase,
  reconcile,
  seenWarningsKey,
  settleLeaves,
  sortPurchases,
  updatePurchases,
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
  const portfolio = useQuery({
    queryKey: ['demo-portfolio', owner],
    queryFn: () => api.demoPortfolio(owner!),
    enabled: on,
    refetchInterval: 60_000,
  })
  // The book as every screen sees it: reconciled with the latest balance read, so an orbit whose coins are gone
  // is closed (and never counted) even before BookKeeper writes that down.
  const read = useMemo<BalanceRead | null>(
    () =>
      // Only a read the server made with its coin list loaded (a warming server lists no holdings at all).
      portfolio.data?.snapshotUpdatedAt
        ? { holdings: portfolio.data.holdings, readAt: portfolio.dataUpdatedAt, knownMints: portfolio.data.knownMints }
        : null,
    [portfolio.data, portfolio.dataUpdatedAt],
  )
  const select = useCallback((list: Purchase[]) => sortPurchases(reconcile(list, read).list), [read])
  const purchases = useQuery({
    queryKey: ['demo-purchases', owner],
    queryFn: () => loadPurchases(AsyncStorage, owner!),
    enabled: on,
    select,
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
    () => guardianWarnings(openPurchases(purchases.data ?? []), check.data),
    [purchases.data, check.data],
  )
  return { owner, on, purchases, portfolio, check, prices, warnings, read }
}

const SETTLE_MS = 3_000

/**
 * Mounted once (app/_layout): finishes the book's paperwork whatever screen is open. Every leave in flight is
 * confirmed by its signature (or found on-chain from its built transaction) and closed; an orbit whose coins
 * the wallet no longer holds is closed too. Re-checks when the app comes back from the wallet.
 */
export function BookKeeper() {
  const { owner, on, read } = useDemoBook()
  const wallet = useWallet()
  const queryClient = useQueryClient()
  const cache = useRef(new Map<string, Uint8Array | null>())
  const raw = useQuery({
    queryKey: ['demo-purchases', owner],
    queryFn: () => loadPurchases(AsyncStorage, owner!),
    enabled: on,
  })
  const flying = (raw.data ?? []).some((p) => p.leaving && !p.cashedOut)

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['demo-purchases'] })
    void queryClient.invalidateQueries({ queryKey: ['demo-portfolio'] })
  }, [queryClient])

  // Back from the wallet (or anywhere): read the book and the balances again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh()
    })
    return () => sub.remove()
  }, [refresh])

  // Write down what the balances show (orbits emptied outside the app's sight).
  useEffect(() => {
    if (!owner || !read || !raw.data || reconcile(raw.data, read).closed.length === 0) return
    void updatePurchases(AsyncStorage, owner, (list) => reconcile(list, read).list)
      .then(refresh)
      .catch(() => undefined)
  }, [owner, read, raw.data, refresh])

  // Settle leaves in flight until none is left.
  useEffect(() => {
    if (!owner || !flying) return
    let busy = false
    const tick = async () => {
      if (busy) return
      busy = true
      try {
        const now = Date.now()
        const { list, changed } = await settleLeaves(
          await loadPurchases(AsyncStorage, owner),
          {
            status: async (sigs) => (await api.demoStatus(sigs)).statuses,
            findSent: (txs) => wallet.findSent(txs.map(base64ToBytes), cache.current),
            blockHeight: () => wallet.blockHeight(),
          },
          now,
        )
        if (changed) {
          // Re-read right before writing: only the settled leaves change, nothing written meanwhile is lost.
          await updatePurchases(AsyncStorage, owner, (cur) =>
            cur.map((p) => {
              const s = list.find((x) => x.id === p.id)
              return s && p.leaving && !p.cashedOut ? s : p
            }),
          )
          refresh()
        }
      } catch {
        // Keep trying: a network blip shouldn't end tracking.
      } finally {
        busy = false
      }
    }
    void tick()
    const timer = setInterval(() => void tick(), SETTLE_MS)
    return () => clearInterval(timer)
  }, [owner, flying, wallet, refresh])

  return null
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
      name: 'Orbit warnings',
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
      const title = fresh.length === 1 ? 'Orbit warning' : `${fresh.length} orbit warnings`
      await notify(title, fresh.map((w) => w.text).join('\n')).catch(() => undefined)
    })()
    return () => {
      stop = true
    }
  }, [owner, check.data, warnings])

  return null
}
