import type { CoinStatus, DemoBuild, DemoCheck, DemoHolding } from '@/lib/api'
import { vsSolana } from '@/lib/format'
import type { KeyValueStore } from '@/lib/mwa'

/**
 * Demo purchases, kept on the phone (per wallet): what each buy paid and got, so My baskets can show each
 * basket's value now and its profit or loss. The coins themselves live on devnet.
 */

export interface PurchaseCoin {
  symbol: string
  name: string
  mainnetMint: string
  amount: number
  amountRaw: string
}

export interface Purchase {
  /** The buy's transaction signature. */
  id: string
  categoryId: string
  categoryName: string
  boughtAt: string
  paidUsd: number
  coins: PurchaseCoin[]
  /** Sent, but not seen confirmed yet. */
  pending?: boolean
  /** When the buy was seen confirmed (balances read before this can't show its coins yet). */
  confirmedAt?: string
  /**
   * A leave in flight, written BEFORE the wallet opens and kept until it's seen on-chain: the wallet round trip
   * can lose the screen (the app is paused, Android recreates it), so the book itself finishes the job.
   */
  leaving?: Leaving
  /** Left the orbit. `usdcOut` is null when the leave was seen only as empty balances (amount unknown). */
  cashedOut?: { at: string; signature?: string; usdcOut: number | null; auto?: boolean }
}

export interface Leaving {
  at: string
  /** The treasury-signed transaction as built (base64): finds it on-chain if the wallet never answered. */
  transaction: string
  lastValidBlockHeight?: number
  usdcOut: number
  /** Set once the wallet returns it. */
  signature?: string
}

/** Cash-out id for the wallet's coins that no recorded purchase accounts for. */
export const EARLIER = 'earlier'

export const purchasesKey = (owner: string) => `narrative-baskets:demo-purchases:v1:${owner}`
export const seenWarningsKey = (owner: string) => `narrative-baskets:guardian-seen:v1:${owner}`

export function purchaseFromBuild(build: DemoBuild, signature: string, now = Date.now()): Purchase {
  return {
    id: signature,
    categoryId: build.categoryId,
    categoryName: build.categoryName ?? build.categoryId,
    boughtAt: new Date(now).toISOString(),
    paidUsd: build.input.amount,
    coins: build.legs.map((l) => ({
      symbol: l.symbol,
      name: l.name,
      mainnetMint: l.mainnetMint,
      amount: l.amountOut,
      amountRaw: l.amountOutRaw,
    })),
    pending: true,
  }
}

export async function loadPurchases(store: KeyValueStore, owner: string): Promise<Purchase[]> {
  try {
    const raw = await store.getItem(purchasesKey(owner))
    const list = raw ? (JSON.parse(raw) as Purchase[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** Read, change and write the wallet's purchases. */
export async function updatePurchases(
  store: KeyValueStore,
  owner: string,
  change: (list: Purchase[]) => Purchase[],
): Promise<Purchase[]> {
  const next = change(await loadPurchases(store, owner))
  await store.setItem(purchasesKey(owner), JSON.stringify(next))
  return next
}

export const upsert = (list: Purchase[], p: Purchase) => [p, ...list.filter((x) => x.id !== p.id)]

/** Mainnet mint -> price (USD): the guardian's snapshot index first, then the portfolio's holdings. */
export function priceMap(check: DemoCheck | undefined, holdings: DemoHolding[] = []): Map<string, number> {
  const out = new Map<string, number>()
  for (const h of holdings) if (h.priceUsd != null) out.set(h.mainnetMint, h.priceUsd)
  for (const [mint, c] of Object.entries(check?.coins ?? {})) if (c?.priceUsd != null) out.set(mint, c.priceUsd)
  return out
}

export interface Valuation {
  /** null when a coin has no price right now. */
  valueUsd: number | null
  pnlUsd: number | null
  pnlPct: number | null
  coins: (PurchaseCoin & { priceUsd: number | null; valueUsd: number | null })[]
}

export function valuePurchase(p: Purchase, prices: Map<string, number>): Valuation {
  const coins = p.coins.map((c) => {
    const priceUsd = prices.get(c.mainnetMint) ?? null
    return { ...c, priceUsd, valueUsd: priceUsd == null ? null : c.amount * priceUsd }
  })
  const valueUsd = coins.some((c) => c.valueUsd == null) ? null : coins.reduce((s, c) => s + c.valueUsd!, 0)
  const pnlUsd = valueUsd == null ? null : valueUsd - p.paidUsd
  return { valueUsd, pnlUsd, pnlPct: pnlUsd == null || p.paidUsd <= 0 ? null : pnlUsd / p.paidUsd, coins }
}

/**
 * Coins in the wallet that no open purchase accounts for (bought before purchases were recorded, or on
 * another phone): amount held minus what open purchases hold.
 */
export function untracked(holdings: DemoHolding[], open: Purchase[]): DemoHolding[] {
  const claimed = new Map<string, number>()
  for (const p of open)
    for (const c of p.coins) claimed.set(c.mainnetMint, (claimed.get(c.mainnetMint) ?? 0) + c.amount)
  return holdings.flatMap((h) => {
    const rest = h.amount - (claimed.get(h.mainnetMint) ?? 0)
    if (rest <= h.amount * 1e-6) return []
    // Raw units, exact when the server reports them (an older server doesn't: then from the whole amount).
    const dec = h.decimals ?? 6
    let raw: bigint
    try {
      const claimedRaw = open
        .flatMap((p) => p.coins.filter((c) => c.mainnetMint === h.mainnetMint))
        .reduce((s, c) => s + BigInt(c.amountRaw), 0n)
      raw = h.amountRaw != null ? BigInt(h.amountRaw) - claimedRaw : BigInt(Math.floor(rest * 10 ** dec))
    } catch {
      raw = BigInt(Math.floor(rest * 10 ** dec))
    }
    if (raw <= 0n) return []
    return [{ ...h, amount: rest, amountRaw: raw.toString(), valueUsd: h.priceUsd == null ? null : rest * h.priceUsd }]
  })
}

/** Still in orbit: not left (a closed orbit never counts toward any total). */
export const isOpen = (p: Purchase) => !p.cashedOut
export const openPurchases = (list: Purchase[]) => list.filter(isOpen)

/** Mark a purchase as left (idempotent: the first record wins). */
export function markLeft(list: Purchase[], id: string, done: NonNullable<Purchase['cashedOut']>): Purchase[] {
  return list.map((p) =>
    p.id === id && !p.cashedOut ? { ...p, pending: false, leaving: undefined, cashedOut: done } : p,
  )
}

/** Balances read within this long after a buy confirmed may predate it. */
export const BALANCE_GRACE_MS = 60_000
/** "About zero": under 1% of what the orbit bought (dust and rounding). */
const DUST = 0.01

export interface BalanceRead {
  holdings: DemoHolding[]
  /** When the balances were read (ms). */
  readAt: number
  /** Mainnet mints the server could look up; a coin it can't is never taken as sold. Absent: all. */
  knownMints?: string[]
}

/** The wallet holds about none of any coin this orbit bought, in a balance read made after it confirmed. */
export function emptied(p: Purchase, read: BalanceRead): boolean {
  if (p.cashedOut || p.pending || p.coins.length === 0) return false
  const since = Date.parse(p.confirmedAt ?? p.boughtAt) + BALANCE_GRACE_MS
  if (!(read.readAt > since)) return false
  const known = read.knownMints ? new Set(read.knownMints) : null
  const held = new Map<string, number>()
  for (const h of read.holdings) held.set(h.mainnetMint, (held.get(h.mainnetMint) ?? 0) + h.amount)
  return p.coins.every((c) => (!known || known.has(c.mainnetMint)) && (held.get(c.mainnetMint) ?? 0) <= c.amount * DUST)
}

/**
 * Reconcile the book with the wallet: an open orbit whose coins are all gone was left (from this phone with the
 * screen lost, or elsewhere). It's closed, not an error; what it returned is known only if a leave was recorded.
 */
export function reconcile(
  list: Purchase[],
  read: BalanceRead | null,
  now = Date.now(),
): { list: Purchase[]; closed: string[] } {
  if (!read) return { list, closed: [] }
  const closed: string[] = []
  const next = list.map((p) => {
    if (!emptied(p, read)) return p
    closed.push(p.id)
    return {
      ...p,
      leaving: undefined,
      cashedOut: {
        at: new Date(now).toISOString(),
        signature: p.leaving?.signature,
        usdcOut: p.leaving?.signature ? p.leaving.usdcOut : null,
        auto: true,
      },
    }
  })
  return closed.length ? { list: next, closed } : { list, closed }
}

export interface LeaveChain {
  /** Devnet status per signature (null: not seen yet). */
  status(signatures: string[]): Promise<({ state: 'confirmed' | 'failed' | 'pending' | string } | null)[]>
  /** The signature each built transaction landed with, if found on-chain. */
  findSent(transactions: string[]): Promise<(string | undefined)[]>
  blockHeight(): Promise<number>
}

/** A leave the wallet never answered for is searched for this long (unless its blockhash expires first). */
export const LEAVE_SEARCH_MS = 3 * 60_000

/**
 * Settle every leave in flight by its signature: confirmed -> closed (with what it returned); failed -> back in
 * orbit. Without a signature (the wallet never answered), look for the built transaction on-chain until its
 * blockhash expires. Returns the new list and whether anything changed.
 */
export async function settleLeaves(
  list: Purchase[],
  chain: LeaveChain,
  now = Date.now(),
): Promise<{ list: Purchase[]; changed: boolean }> {
  const flying = list.filter((p) => p.leaving && !p.cashedOut)
  if (flying.length === 0) return { list, changed: false }
  let next = list
  const lost = flying.filter((p) => !p.leaving!.signature)
  if (lost.length) {
    const height = await chain.blockHeight().catch(() => null)
    const found = await chain.findSent(lost.map((p) => p.leaving!.transaction)).catch(() => lost.map(() => undefined))
    lost.forEach((p, i) => {
      const sig = found[i]
      const l = p.leaving!
      const expired =
        (height != null && l.lastValidBlockHeight != null && height > l.lastValidBlockHeight) ||
        now - Date.parse(l.at) > LEAVE_SEARCH_MS
      if (sig) next = next.map((x) => (x.id === p.id ? { ...x, leaving: { ...l, signature: sig } } : x))
      else if (expired) next = next.map((x) => (x.id === p.id ? { ...x, leaving: undefined } : x))
    })
  }
  const signed = next.filter((p) => p.leaving?.signature && !p.cashedOut)
  if (signed.length) {
    const statuses = await chain.status(signed.map((p) => p.leaving!.signature!)).catch(() => signed.map(() => null))
    signed.forEach((p, i) => {
      const st = statuses[i]?.state
      const l = p.leaving!
      if (st === 'confirmed')
        next = markLeft(next, p.id, { at: new Date(now).toISOString(), signature: l.signature, usdcOut: l.usdcOut })
      else if (st === 'failed') next = next.map((x) => (x.id === p.id ? { ...x, leaving: undefined } : x))
      // Never seen on-chain long after it was sent (its blockhash has long expired): it won't land.
      else if (st !== 'pending' && now - Date.parse(l.at) > LEAVE_SEARCH_MS)
        next = next.map((x) => (x.id === p.id ? { ...x, leaving: undefined } : x))
    })
  }
  return { list: next, changed: next !== list }
}

/** Open purchases first (newest first), then cashed-out ones. */
export const sortPurchases = (list: Purchase[]) =>
  [...list].sort((a, b) => Number(!!a.cashedOut) - Number(!!b.cashedOut) || b.boughtAt.localeCompare(a.boughtAt))

export interface GuardianWarning {
  /** Stable across app opens, to notify once per new warning. */
  key: string
  purchaseId: string
  /** "GRIFFAIN no longer passes: pool too small. Consider cashing out." */
  text: string
  /** The plain sentence behind it. */
  detail?: string
}

/**
 * Guardian: re-check each open purchase against the latest snapshot. A held coin that now fails a safety
 * check, or a theme now Fading, is a warning.
 */
export function guardianWarnings(open: Purchase[], check: DemoCheck | undefined): GuardianWarning[] {
  if (!check) return []
  const out: GuardianWarning[] = []
  for (const p of open) {
    if (p.cashedOut || p.pending) continue
    for (const c of p.coins) {
      const st: CoinStatus | null | undefined = check.coins[c.mainnetMint]
      if (st?.status !== 'fail') continue
      const f = st.failures[0]
      out.push({
        key: `${p.id}:${c.mainnetMint}:${f?.check ?? 'fail'}`,
        purchaseId: p.id,
        text: `${c.symbol} no longer passes: ${f?.short ?? 'a safety check fails'}. Consider leaving orbit.`,
        detail: f?.plain,
      })
    }
    const t = check.themes[p.categoryId]
    if (t?.trend === 'Fading') {
      const vs = t.vsSolana7d
      out.push({
        key: `${p.id}:theme:fading`,
        purchaseId: p.id,
        text: `${p.categoryName} is now Fading${vs != null ? ` (${vsSolana(vs)})` : ''}. Consider leaving orbit.`,
      })
    } else if (t && !t.buyable && t.note) {
      out.push({
        key: `${p.id}:theme:unlisted`,
        purchaseId: p.id,
        text: `${p.categoryName} can no longer hold an orbit. Consider leaving orbit.`,
        detail: t.note,
      })
    }
  }
  return out
}

/** Warnings not seen before, and the updated seen list (only current warnings are kept). */
export function newWarnings(warnings: GuardianWarning[], seen: string[]): { fresh: GuardianWarning[]; seen: string[] } {
  const was = new Set(seen)
  return { fresh: warnings.filter((w) => !was.has(w.key)), seen: warnings.map((w) => w.key) }
}

/** Mints and themes the guardian should look up for these purchases. */
export function checkRequest(list: Purchase[], holdings: DemoHolding[] = []) {
  const open = list.filter(isOpen)
  return {
    categoryIds: [...new Set(open.map((p) => p.categoryId))].slice(0, 50),
    mints: [
      ...new Set([...open.flatMap((p) => p.coins.map((c) => c.mainnetMint)), ...holdings.map((h) => h.mainnetMint)]),
    ].slice(0, 200),
  }
}
