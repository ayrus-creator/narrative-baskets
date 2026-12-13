/**
 * Per-coin buying, for phones too slow for one approval of the whole basket: Phantom on a Galaxy J7 Duo
 * didn't even show the approval for 4 swaps within Mobile Wallet Adapter's 90 s request limit. Each coin
 * is rebuilt (fresh quote and blockhash) right before its own wallet request, one after another.
 *
 * Also holds the stored "approve each coin separately" preference.
 */
import { ApiError, SwapBuild, SwapLeg } from '@/lib/api'
import { base64ToBytes, bytesToBase64 } from '@/lib/format'
import { describeMwaError, errorCode, KeyValueStore, SendOutcome, WalletTimeoutError } from '@/lib/mwa'

export type CoinState = 'waiting' | 'building' | 'signing' | 'sent' | 'failed' | 'timeout' | 'skipped'

export interface CoinStep {
  coinId: string
  symbol: string
  state: CoinState
  /** Why it failed or was skipped. */
  error?: string
}

export interface PerCoinDeps {
  /** POST /swap/build for these coins only (same amount, asset and theme as the preview). */
  build: (coinIds: string[]) => Promise<SwapBuild>
  /** One wallet request (lib/mwa.ts signAndSend): outcomes, and the transactions as signed (fresh blockhash). */
  signAndSend: (
    transactions: Uint8Array[],
  ) => Promise<{ outcomes: SendOutcome[]; transactions: Uint8Array[]; lastValidBlockHeight?: number }>
  /** Called with a fresh copy of the steps whenever one changes. */
  onStep: (steps: CoinStep[]) => void
}

/** What the results screen needs: legs and transactions as actually signed, aligned signatures. */
export interface PerCoinResult {
  build: SwapBuild
  /** One per ready leg of `build`; '' where nothing was sent. */
  signatures: string[]
  sendErrors: (string | undefined)[]
  /** A coin's wallet request timed out: look for it on-chain. */
  timedOut: boolean
  steps: CoinStep[]
}

/** Allowed drop of a coin's guaranteed minimum between the preview and its fresh build. */
const MIN_OUT_TOLERANCE = 0.99

const reasonOf = (e: unknown) => {
  if (e instanceof ApiError) {
    const legs = e.body?.legs as SwapLeg[] | undefined
    return legs?.[0]?.error ?? e.message
  }
  return e instanceof Error ? e.message : String(e)
}

/**
 * Buy each ready coin of `previewed` with its own wallet request. A coin that can't be built, whose price
 * moved more than 1%, that the user declines, or that the network refuses is marked failed and the next
 * coin goes on. A wallet timeout or a broken session stops the run: the coins after it are skipped (and
 * can be retried).
 */
export async function buyPerCoin(previewed: SwapBuild, deps: PerCoinDeps): Promise<PerCoinResult> {
  const ready = previewed.legs.filter((l) => l.status === 'ready')
  const steps: CoinStep[] = ready.map((l) => ({ coinId: l.coinId, symbol: l.symbol, state: 'waiting' }))
  const set = (i: number, patch: Partial<CoinStep>) => {
    steps[i] = { ...steps[i]!, ...patch }
    deps.onStep(steps.map((s) => ({ ...s })))
  }
  /** The fresh leg, its transaction, signature, send error and blockhash expiry, per ready coin. */
  const done: {
    leg?: SwapLeg
    tx?: string
    signature?: string
    error?: string
    lastValidBlockHeight?: number | null
  }[] = ready.map(() => ({}))
  let timedOut = false
  let stop: string | undefined

  for (const [i, before] of ready.entries()) {
    if (stop) {
      set(i, { state: 'skipped', error: stop })
      continue
    }
    set(i, { state: 'building' })
    let fresh: SwapBuild
    try {
      fresh = await deps.build([before.coinId])
    } catch (e) {
      set(i, { state: 'failed', error: reasonOf(e) })
      continue
    }
    const leg = fresh.legs.find((l) => l.coinId === before.coinId)
    const tx = fresh.transactions[0]
    if (!leg || leg.status !== 'ready' || !tx) {
      set(i, { state: 'failed', error: leg?.error ?? 'could not be prepared' })
      continue
    }
    if (before.minimumOut != null && leg.minimumOut != null && leg.minimumOut < before.minimumOut * MIN_OUT_TOLERANCE) {
      set(i, { state: 'failed', error: 'the price moved more than 1% since your preview, so it was not bought' })
      continue
    }
    done[i] = { leg, tx, lastValidBlockHeight: fresh.lastValidBlockHeight }
    set(i, { state: 'signing' })
    try {
      const r = await deps.signAndSend([base64ToBytes(tx)])
      // Keep the transaction as the wallet got it (fresh blockhash), for the on-chain lookup.
      if (r.transactions[0]) done[i]!.tx = bytesToBase64(r.transactions[0])
      if (r.lastValidBlockHeight) done[i]!.lastValidBlockHeight = r.lastValidBlockHeight
      const [outcome] = r.outcomes
      if (outcome?.signature) {
        done[i]!.signature = outcome.signature
        set(i, { state: 'sent' })
      } else {
        done[i]!.error = outcome?.error ?? 'the wallet did not return a signature'
        set(i, { state: 'failed', error: done[i]!.error })
      }
    } catch (e) {
      if (e instanceof WalletTimeoutError) {
        timedOut = true
        if (e.transactions[0]) done[i]!.tx = bytesToBase64(e.transactions[0])
        if (e.lastValidBlockHeight) done[i]!.lastValidBlockHeight = e.lastValidBlockHeight
        set(i, { state: 'timeout', error: describeMwaError(e) })
        stop = `not tried: your wallet timed out on ${before.symbol}`
        continue
      }
      done[i]!.error = describeMwaError(e)
      set(i, { state: 'failed', error: done[i]!.error })
      // The user declined this coin: go on with the next. Anything else: the wallet session is in trouble.
      if (!errorCode(e).startsWith('ERROR_NOT_SIGNED')) stop = `not tried: the wallet stopped at ${before.symbol}`
    }
  }

  // Rebuild the basket view from what was actually signed, in the preview's order.
  const legs: SwapLeg[] = []
  const transactions: string[] = []
  const signatures: string[] = []
  const sendErrors: (string | undefined)[] = []
  let k = 0
  for (const l of previewed.legs) {
    if (l.status !== 'ready') {
      legs.push(l)
      continue
    }
    const i = k++
    const d = done[i]!
    if (!d.leg || !d.tx) {
      legs.push({ ...l, status: 'failed', transaction: undefined, error: steps[i]!.error ?? 'not bought' })
      continue
    }
    legs.push(d.leg)
    transactions.push(d.tx)
    signatures.push(d.signature ?? '')
    sendErrors.push(steps[i]!.state === 'timeout' ? undefined : d.error)
  }
  const timedOutIndex = steps.findIndex((s) => s.state === 'timeout')
  const heights = done.map((d) => d.lastValidBlockHeight).filter((h): h is number => typeof h === 'number')
  const build: SwapBuild = {
    ...previewed,
    legs,
    transactions,
    lastValidBlockHeight:
      timedOutIndex >= 0
        ? (done[timedOutIndex]!.lastValidBlockHeight ?? null)
        : heights.length
          ? Math.max(...heights)
          : null,
  }
  return { build, signatures, sendErrors, timedOut, steps }
}

/** "Approve each coin separately", per device. `auto`: switched on by the app after a slow wallet. */
export interface BuyModePref {
  perCoin: boolean
  auto?: boolean
  /** Diagnostic: build legacy swaps without address lookup tables (simpler routes, maybe worse prices). */
  simpleRoutes?: boolean
}

export const BUY_MODE_KEY = 'narrative-baskets:buy-mode:v1'

export async function loadBuyMode(store: KeyValueStore): Promise<BuyModePref> {
  try {
    const raw = await store.getItem(BUY_MODE_KEY)
    const p = raw ? (JSON.parse(raw) as BuyModePref) : null
    return p && typeof p.perCoin === 'boolean' ? p : { perCoin: false }
  } catch {
    return { perCoin: false }
  }
}

export async function saveBuyMode(store: KeyValueStore, pref: BuyModePref): Promise<void> {
  await store.setItem(BUY_MODE_KEY, JSON.stringify(pref))
}

/** A send error that means the transaction's blockhash ran out before it landed (the wallet was too slow). */
export const isExpiry = (error: string | undefined) =>
  !!error && /expired|blockhash not found|block height exceeded/i.test(error)
