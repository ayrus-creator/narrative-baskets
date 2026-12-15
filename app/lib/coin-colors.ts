import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useSyncExternalStore } from 'react'
import { api } from '@/lib/api'

/**
 * Each chrome coin is tinted with the coin's own colour: a hand-picked colour (or two, as a gradient) for the
 * best-known coins, and for the rest the dominant colour of its CoinGecko logo, picked by the server
 * (GET /coin-color) and kept on the phone. No colour (a grey logo, or not a PNG): plain chrome.
 */
export type CoinTint = readonly string[]

/** The best-known coins, by symbol. Two colours: a diagonal gradient (SOL's purple to teal). */
export const TINT_OVERRIDES: Record<string, CoinTint> = {
  BTC: ['#F2A93B'],
  ETH: ['#B8C0D2'],
  SOL: ['#9945FF', '#14F1B5'],
  USDC: ['#2775CA'],
  USDT: ['#26A17B'],
  JUP: ['#22C55E'],
  BONK: ['#FF8A1F'],
  WIF: ['#C9966B'],
  POPCAT: ['#E8B04A'],
  PYTH: ['#8B5CF6'],
  JTO: ['#AAB2BD'],
  RENDER: ['#E5322D'],
  RAY: ['#6E5BFF'],
  ORCA: ['#FFD15C'],
  HNT: ['#474DFF'],
  TRUMP: ['#E0B040'],
  PENGU: ['#7FB3FF'],
  FARTCOIN: ['#7CC242'],
  MEW: ['#F0A8C8'],
  DOGE: ['#C2A633'],
  SHIB: ['#FFA409'],
  PEPE: ['#4C9540'],
  XRP: ['#8A93A6'],
  BNB: ['#F3BA2F'],
  ADA: ['#3468D1'],
  LINK: ['#2A5ADA'],
  TRX: ['#EB0029'],
  AVAX: ['#E84142'],
  DOT: ['#E6007A'],
  POL: ['#8247E5'],
  TON: ['#0098EA'],
  SUI: ['#4DA2FF'],
  DRIFT: ['#7E6CF6'],
  GRASS: ['#B8F84B'],
  W: ['#C9CED6'],
  KMNO: ['#53A0FF'],
}

const STORE_KEY = 'narrative-baskets:coin-colors:v1'

/** Logo colour per image URL: a colour, null (plain chrome), or missing (not asked yet). */
const colors = new Map<string, string | null>()
const pending = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
let loaded: Promise<void> | null = null
let fetching = true
let saveTimer: ReturnType<typeof setTimeout> | null = null

/** Tests: don't ask the server for logo colours. */
export function setCoinColorFetching(on: boolean) {
  fetching = on
}

const emit = () => {
  version++
  listeners.forEach((l) => l())
}

function load(): Promise<void> {
  loaded ??= AsyncStorage.getItem(STORE_KEY)
    .then((raw) => {
      const saved = raw ? (JSON.parse(raw) as Record<string, string | null>) : {}
      for (const [k, v] of Object.entries(saved)) if (!colors.has(k)) colors.set(k, v)
      emit()
    })
    .catch(() => undefined)
  return loaded
}

function save() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    void AsyncStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(colors))).catch(() => undefined)
  }, 2_000)
}

async function ask(image: string) {
  if (pending.has(image) || colors.has(image) || !fetching) return
  pending.add(image)
  await load()
  if (colors.has(image)) return void pending.delete(image)
  try {
    colors.set(image, (await api.coinColor(image)).color)
    save()
    emit()
  } catch {
    // Offline or busy: plain chrome for now, asked again next launch.
  } finally {
    pending.delete(image)
  }
}

const isCoinGeckoLogo = (u: string) => /^https:\/\/(coin-images|assets)\.coingecko\.com\//.test(u)

/** The tint for a coin, without asking the server: its override, its cached logo colour, or null. */
export function coinTint(symbol: string, image?: string | null): CoinTint | null {
  const o = TINT_OVERRIDES[symbol.replace(/^\$/, '').toUpperCase()]
  if (o) return o
  const c = image ? colors.get(image) : undefined
  return c ? [c] : null
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
const getVersion = () => version

/** The coin's tint; asks the server for its logo colour once (then cached on the phone) when it isn't known. */
export function useCoinTint(symbol: string, image?: string | null): CoinTint | null {
  useSyncExternalStore(subscribe, getVersion, getVersion)
  const tint = coinTint(symbol, image)
  const needs = !tint && !!image && isCoinGeckoLogo(image) && !colors.has(image)
  useEffect(() => {
    if (needs && image) void ask(image)
  }, [needs, image])
  return tint
}

/** Tints for a list of coins (one hook for many); asks the server once for any logo colour not known yet. */
export function useCoinTints(coins: readonly { symbol: string; image?: string | null }[]): (CoinTint | null)[] {
  const v = useSyncExternalStore(subscribe, getVersion, getVersion)
  const key = coins.map((c) => `${c.symbol}|${c.image ?? ''}`).join(',')
  useEffect(() => {
    for (const c of coins) {
      if (!coinTint(c.symbol, c.image) && c.image && isCoinGeckoLogo(c.image) && !colors.has(c.image)) void ask(c.image)
    }
    // `coins` is described by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return coins.map((c) => (v >= 0 ? coinTint(c.symbol, c.image) : null))
}
