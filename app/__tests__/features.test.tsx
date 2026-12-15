import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import * as Notifications from 'expo-notifications'
import * as Sharing from 'expo-sharing'
import type { ReactNode } from 'react'
import { Alert } from 'react-native'
import { requestWidgetUpdate } from 'react-native-android-widget'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const push = vi.fn()
const params = { current: { id: 'artificial-intelligence' } as Record<string, string> }
vi.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => push(...a), replace: (...a: unknown[]) => push(...a) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => params.current,
}))

const ADDRESS = 'User1111111111111111111111111111111111111111'
const wallet = {
  account: { address: ADDRESS, label: 'test' } as { address: string; label: string; instant?: boolean } | undefined,
  signedIn: true,
  connect: vi.fn(async () => ({ address: ADDRESS, label: 'test' })),
  disconnect: vi.fn(),
  signAndSendSerialized: vi.fn(),
  instantAllowed: true,
  tryInstantly: vi.fn(),
}
vi.mock('@/components/wallet-provider', () => ({ useWallet: () => wallet }))
vi.mock('@/components/mode-provider', () => ({
  useMode: () => ({ mode: 'demo', isDemo: true, cluster: {}, setMode: vi.fn() }),
}))

import BasketScreen from '@/app/basket/[id]'
import HomeScreen from '@/app/(tabs)/index'
import PortfolioScreen from '@/app/(tabs)/baskets'
import SettingsScreen from '@/app/(tabs)/profile'
import { BookSync, DIGEST_ID } from '@/components/book-sync'
import { SETTINGS_KEY, SettingsProvider } from '@/components/settings-provider'
import { WELCOMED_KEY } from '@/components/welcome'
import { setDisplay } from '@/lib/money'
import { purchasesKey, type Purchase } from '@/lib/purchases'
import { readWidgetData } from '@/widgets/widget-data'

function withApp(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <QueryClientProvider client={qc}>
      <SettingsProvider>{ui}</SettingsProvider>
    </QueryClientProvider>
  )
}

type Reply = { status?: number; body: unknown }
function stubFetch(routes: Record<string, (init?: RequestInit) => Reply>) {
  const calls: { path: string; body?: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const h = routes[path]
    if (!h) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 })
    const r = h(init)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return calls
}

const now = new Date().toISOString()
const NARRATIVES = {
  updatedAt: now,
  universeUpdatedAt: now,
  basketUsd: 100,
  narratives: [
    {
      id: 'artificial-intelligence',
      name: 'AI',
      flag: 'basketable',
      solanaTokenCount: 40,
      heat: { label: 'HOT', score: 0.9, relativeStrength: 0.05 },
      gates: { passed: 4, failed: 33, topFailureReasons: [] },
      basket: { tokens: [{ coinId: 'nosana', symbol: 'NOS', weight: 1 }] },
    },
  ],
  watchlist: [],
}
const SEEKER = { owner: ADDRESS, seeker: true, sgtMint: 'sgt', skrName: 'alice.skr', checkedAt: now }
const PURCHASE: Purchase = {
  id: 'buysig1',
  categoryId: 'artificial-intelligence',
  categoryName: 'AI',
  boughtAt: '2026-11-01T12:00:00.000Z',
  paidUsd: 4,
  pending: false,
  coins: [{ symbol: 'NOS', name: 'Nosana', mainnetMint: 'nos', amount: 10, amountRaw: '10000000' }],
}
const PORTFOLIO = {
  cluster: 'devnet',
  owner: ADDRESS,
  snapshotUpdatedAt: now,
  usdc: 12,
  totalUsd: 5,
  holdings: [
    {
      coinId: 'nosana',
      symbol: 'NOS',
      name: 'Nosana',
      mainnetMint: 'nos',
      devnetMint: 'devnos',
      amount: 10,
      amountRaw: '10000000',
      decimals: 6,
      priceUsd: 0.5,
      valueUsd: 5,
      themes: [],
    },
  ],
}
const CHECK = {
  snapshotUpdatedAt: now,
  coins: {
    nos: {
      coinId: 'nosana',
      symbol: 'NOS',
      name: 'Nosana',
      mint: 'nos',
      priceUsd: 0.5,
      change24h: 0.25,
      change7d: 0.25,
      status: 'pass',
      failures: [],
    },
  },
  themes: {
    'artificial-intelligence': {
      id: 'artificial-intelligence',
      name: 'AI',
      trend: 'Rising',
      vsSolana7d: 0.05,
      buyable: true,
    },
  },
}
const BASKET = {
  updatedAt: now,
  category: { id: 'artificial-intelligence', name: 'AI' },
  status: 'ok',
  basketUsd: 100,
  heat: { label: 'HOT', score: 0.9 },
  riskometer: null,
  exitCost: null,
  tokens: ['NOS', 'GRASS', 'IO', 'AI16Z'].map((s) => ({
    coinId: s,
    symbol: s,
    name: s,
    mint: s,
    weight: 0.25,
    authority: { label: 'revoked' },
    checks: [],
    plain: [],
    exit: { passed: true, quote: { usdIn: 1, usdOut: 1, priceImpact: 0, exitCost: 0, route: [] } },
  })),
  rejected: Array.from({ length: 33 }, (_, i) => ({
    coinId: `r${i}`,
    symbol: `R${i}`,
    name: `R${i}`,
    stage: 'safety',
    reasons: [],
    checks: [],
    plain: [],
  })),
}
const book = {
  [`/demo/portfolio/${ADDRESS}`]: () => ({ body: PORTFOLIO }),
  '/demo/check': () => ({ body: CHECK }),
}

beforeEach(async () => {
  await AsyncStorage.clear()
  await AsyncStorage.setItem(WELCOMED_KEY, '1')
  push.mockReset()
  wallet.account = { address: ADDRESS, label: 'test' }
  wallet.signedIn = true
  params.current = { id: 'artificial-intelligence' }
  setDisplay({ currency: 'usd', rate: 1, hidden: false })
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Seeker identity', () => {
  it('shows the Seeker badge, the .skr name and the sign-in; the faucet gives the Seeker amount', async () => {
    const calls = stubFetch({
      '/narratives': () => ({ body: NARRATIVES }),
      [`/identity/${ADDRESS}`]: () => ({ body: SEEKER }),
      '/demo/faucet': () => ({ body: { signature: 'f', amount: 25, balance: 25, mint: 'u', seeker: true } }),
      ...book,
    })
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {})
    // The badge and .skr name live on the Profile tab; the faucet on Home.
    const p = await render(withApp(<SettingsScreen />))
    await waitFor(() => expect(p.getByText('◆ Seeker')).toBeTruthy())
    expect(p.getByText('alice.skr')).toBeTruthy()
    expect(p.getAllByText('✓ Signed in with Solana').length).toBeGreaterThan(0)
    await p.unmount()
    const s = await render(withApp(<HomeScreen />))
    await waitFor(() => expect(s.getByText('Get 25 demo USDC (Seeker perk)')).toBeTruthy())
    await fireEvent.press(s.getByText('Get 25 demo USDC (Seeker perk)'))
    await waitFor(() => expect(alert).toHaveBeenCalled())
    expect(alert.mock.calls[0]![1]).toMatch(/25 demo USDC arrived \(Seeker perk\)/)
    expect(calls.some((c) => c.path === `/identity/${ADDRESS}`)).toBe(true)
  })

  it('not a Seeker: no badge, the usual 10; the in-app demo account is never looked up', async () => {
    wallet.signedIn = false
    const calls = stubFetch({
      '/narratives': () => ({ body: NARRATIVES }),
      [`/identity/${ADDRESS}`]: () => ({ body: { ...SEEKER, seeker: false, skrName: null } }),
      ...book,
    })
    const s = await render(withApp(<HomeScreen />))
    await waitFor(() => expect(calls.some((c) => c.path === `/identity/${ADDRESS}`)).toBe(true))
    await act(async () => {})
    expect(s.queryByText('◆ Seeker')).toBeNull()
    expect(s.getByText('Get 10 demo USDC')).toBeTruthy()
    await cleanup()

    wallet.account = { address: ADDRESS, label: 'Demo account', instant: true }
    const calls2 = stubFetch({ '/narratives': () => ({ body: NARRATIVES }), ...book })
    await render(withApp(<HomeScreen />))
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(calls2.some((c) => c.path.startsWith('/identity'))).toBe(false)
  })
})

describe('Hide amounts and currency', () => {
  it('tapping the balance hides every amount, and tapping again shows them', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }), ...book })
    const s = await render(withApp(<HomeScreen />))
    await waitFor(() => expect(s.getByText(/12 demo USDC \+ \$5\.00 in orbits/)).toBeTruthy())
    // The hero: everything as one number.
    expect(s.getByText('Your money')).toBeTruthy()
    expect(s.getByText('$17.00')).toBeTruthy()
    await fireEvent.press(s.getByLabelText('Hide amounts'))
    await waitFor(() => expect(s.getByText(/\*\*\*\* demo USDC \+ \*\*\*\* in orbits/)).toBeTruthy())
    expect(JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!)).toMatchObject({ hidden: true })
    await fireEvent.press(s.getByLabelText('Show amounts'))
    await waitFor(() => expect(s.getByText(/12 demo USDC \+ \$5\.00 in orbits/)).toBeTruthy())
  })

  it('Settings: choosing INR converts values at CoinGecko’s rate (GET /fx)', async () => {
    const calls = stubFetch({ '/fx': () => ({ body: { base: 'usd', rates: { usd: 1, inr: 84.5, eur: 0.92 } } }) })
    const s = await render(withApp(<SettingsScreen />))
    expect(s.getByText('Values show in US dollars.')).toBeTruthy()
    await fireEvent.press(s.getByText('INR ₹'))
    await waitFor(() => expect(s.getByText(/1 USD = 84\.50 INR.*\$10 = ₹845\./)).toBeTruthy())
    expect(calls.some((c) => c.path === '/fx')).toBe(true)
    expect(JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!)).toMatchObject({ currency: 'inr' })
    expect(s.getAllByText('✓ Signed in with Solana').length).toBeGreaterThan(0)
  })

  it('My baskets in EUR', async () => {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ currency: 'eur', hidden: false }))
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({ '/fx': () => ({ body: { base: 'usd', rates: { usd: 1, eur: 0.9 } } }), ...book })
    const s = await render(withApp(<PortfolioScreen />))
    // 10 NOS x $0.50 = $5.00 = €4.50; paid $4 = €3.60.
    await waitFor(() => expect(s.getAllByText('€4.50').length).toBeGreaterThan(0))
    expect(s.getByText(/for €3\.60/)).toBeTruthy()
  })
})

describe('Share card', () => {
  it('My baskets: shares an image card with the basket’s safe and rejected coin counts', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    const calls = stubFetch({ ...book, '/baskets/artificial-intelligence': () => ({ body: BASKET }) })
    const share = vi.mocked(Sharing.shareAsync)
    share.mockClear()
    const s = await render(withApp(<PortfolioScreen />))
    await waitFor(() => expect(s.getByText('Share')).toBeTruthy())
    await fireEvent.press(s.getByText('Share'))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    expect(share.mock.calls[0]![0]).toBe('file:///tmp/card.png')
    expect(share.mock.calls[0]![1]).toMatchObject({
      mimeType: 'image/png',
      dialogTitle: 'I’m in the AI orbit: 1 moon, 33 couldn’t hold orbit · Orbit',
    })
    expect(calls.some((c) => c.path === '/baskets/artificial-intelligence')).toBe(true)
  })

  it('basket factsheet: "I bought" once you hold it', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({ ...book, '/baskets/artificial-intelligence': () => ({ body: BASKET }) })
    const share = vi.mocked(Sharing.shareAsync)
    share.mockClear()
    const s = await render(withApp(<BasketScreen />))
    await waitFor(() => expect(s.getByText('Share this orbit')).toBeTruthy())
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    await fireEvent.press(s.getByText('Share this orbit'))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    expect(share.mock.calls[0]![1]!.dialogTitle).toBe('I’m in the AI orbit: 4 moons, 33 couldn’t hold orbit · Orbit')
  })
})

describe('Widgets and the weekly digest', () => {
  it('writes the widgets’ numbers, asks both widgets to redraw, and schedules the Sunday digest', async () => {
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }), ...book })
    const update = vi.mocked(requestWidgetUpdate)
    update.mockClear()
    const schedule = vi.mocked(Notifications.scheduleNotificationAsync)
    schedule.mockClear()
    await render(withApp(<BookSync />))
    await waitFor(() => expect(schedule).toHaveBeenCalled())
    await waitFor(() =>
      expect([...new Set(update.mock.calls.map((c) => c[0].widgetName))].sort()).toEqual([
        'MyBaskets',
        'ThemeOfTheDay',
      ]),
    )
    const data = await readWidgetData(AsyncStorage)
    // $5 now; NOS +25% today -> +$1.00 (+25.0%).
    expect(data.baskets).toMatchObject({ value: '$5.00', today: '+$1.00 (+25.0%) today', trend: 'up' })
    expect(data.theme).toMatchObject({ name: 'AI', vs: '+5.0% vs Solana this week' })
    expect(schedule.mock.calls.at(-1)![0]).toMatchObject({
      identifier: DIGEST_ID,
      content: {
        title: 'Your orbits this week',
        body: '1 orbit worth $5.00, +$1.00 (+25.0%) this week. Heating up: AI. No guardian warnings: every moon still passes the safety checks.',
      },
      trigger: { type: 'weekly', weekday: 1, hour: 18, minute: 0 },
    })
  })
})

describe('Weekly digest sheet', () => {
  it('opens from Profile: plain explanation, a notification preview, and an on/off switch that sticks', async () => {
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }), ...book })
    const s = await render(withApp(<SettingsScreen />))
    await waitFor(() => expect(s.getByText('On · Sunday at 6 pm')).toBeTruthy())
    await fireEvent.press(s.getByText('What’s in it ›'))
    const sheet = s.getByTestId('digest-sheet')
    expect(
      within(sheet).getByText(
        'Every Sunday at 6 pm: how your orbits did this week, which themes heated up or cooled down, and any guardian warnings.',
      ),
    ).toBeTruthy()
    expect(within(sheet).getByTestId('digest-preview')).toBeTruthy()
    expect(within(sheet).getByText('Your orbits this week')).toBeTruthy()

    await fireEvent(within(sheet).getByLabelText('Weekly digest'), 'valueChange', false)
    await waitFor(() => expect(s.getByText('Off')).toBeTruthy())
    expect(JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!)).toMatchObject({ digest: false })
  })

  it('switched off, BookSync cancels the scheduled digest instead of scheduling one', async () => {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ currency: 'usd', hidden: false, digest: false }))
    await AsyncStorage.setItem(purchasesKey(ADDRESS), JSON.stringify([PURCHASE]))
    stubFetch({ '/narratives': () => ({ body: NARRATIVES }), ...book })
    const schedule = vi.mocked(Notifications.scheduleNotificationAsync)
    const cancel = vi.mocked(Notifications.cancelScheduledNotificationAsync)
    schedule.mockClear()
    cancel.mockClear()
    await render(withApp(<BookSync />))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(DIGEST_ID))
    await act(async () => new Promise((r) => setTimeout(r, 100)))
    expect(schedule.mock.calls.filter((c) => c[0].identifier === DIGEST_ID)).toEqual([])
  })
})
