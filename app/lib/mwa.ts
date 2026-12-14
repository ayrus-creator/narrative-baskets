/**
 * Mobile Wallet Adapter, used directly (no Seeker Connect wrapper): every wallet request runs in ONE
 * session that first authorizes (silently, with the stored auth token, when there is one) and then
 * does the work. Works with any MWA wallet: Phantom, Solflare, Seed Vault on Seeker.
 *
 * The session is the native module's raw JSON-RPC (lib/mwa-native.ts), not the library's `transact()`
 * proxy: the proxy turns `authorize` + auth_token into a legacy `reauthorize` for wallets that report the
 * legacy protocol, and here we decide exactly which method is sent.
 *
 * Every step and every error is logged to the Metro console with the `[MWA]` prefix.
 *
 * The logic takes its native pieces (session, storage, RPC send) as arguments so it can be tested.
 */
import { getBase58Decoder, getTransactionDecoder } from '@solana/kit'
import { fromUint8Array, toUint8Array } from 'js-base64'
import { isUnsigned, mergeSignatures, withBlockhash } from '@/lib/blockhash'

// Types and constants mirrored from @solana-mobile/mobile-wallet-adapter-protocol, so this file
// doesn't load its native module (tests run in Node). The provider passes the real `transact`.
export interface MwaAccount {
  /** base64, as MWA returns it */
  address: string
  label?: string
}
export interface MwaAuthorizationResult {
  accounts: readonly MwaAccount[]
  auth_token: string
  wallet_uri_base?: string
  /** Present when `authorize` carried a sign_in_payload and the wallet supports Sign In With Solana. */
  sign_in_result?: MwaSignInResult
}
/** MWA 2 Sign In With Solana result (all base64). */
export interface MwaSignInResult {
  address: string
  signed_message: string
  signature: string
  signature_type?: string
}
export interface MwaCapabilities {
  max_transactions_per_request?: number
  features?: readonly string[]
  supports_sign_and_send_transactions?: boolean
}
/** 'v1' = MWA 2.x; 'legacy' = MWA 1.x (authorize takes `cluster`, re-authorization is `reauthorize`). */
export type ProtocolVersion = 'v1' | 'legacy'
/** One open wallet session: raw MWA JSON-RPC calls (snake_case method names). */
export interface MwaSession {
  protocolVersion: ProtocolVersion
  invoke(method: string, params: Record<string, unknown>): Promise<unknown>
}
/** Open a session, run `run` in it, close it. */
export type MwaOpenSession = <T>(run: (session: MwaSession) => Promise<T>) => Promise<T>
export interface MwaIdentity {
  name: string
  uri: string
  /** Relative to `uri`. */
  icon?: string
}

/** What the app keeps between launches: enough to show the account and reauthorize silently. */
export interface StoredWallet {
  address: string
  label: string
  authToken: string
  chain: string
  /** The identity the token was issued to; a token for another identity is never reused. */
  identity: MwaIdentity
  walletUriBase?: string
  /** When this account signed in with Sign In With Solana (verified by the server). */
  signedInAt?: string
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface MwaDeps {
  openSession: MwaOpenSession
  store: KeyValueStore
  chain: string
  identity: MwaIdentity
  /** Send a signed wire transaction (base64) through RPC; resolves to its signature. */
  sendRaw: (base64: string) => Promise<string>
  /**
   * The latest blockhash ("confirmed"). If given, it is written into the unsigned transactions inside the
   * session right before each signing request: mainnet's ~213 ms slots leave a blockhash only ~31 s.
   */
  latestBlockhash?: () => Promise<{ blockhash: string; lastValidBlockHeight: number; slot?: number }>
  /** Wallet experiments switched on in the Wallet test screen, read at the start of each signing. */
  experiments?: () => Promise<MwaExperiments>
  log?: (...args: unknown[]) => void
}

/** Debug switches for the signing session (Wallet test screen). All off is the normal path. */
export interface MwaExperiments {
  /** Skip the stored token: a fresh, visible authorize in the signing session. */
  visibleAuthorize?: boolean
  /** Don't ask get_capabilities: send the signing request right after authorize. */
  skipCapabilities?: boolean
  /** Ask sign_transactions first (we send through RPC) instead of sign_and_send_transactions. */
  signFirst?: boolean
  /** Leave min_context_slot out of sign_and_send_transactions (Phantom then never answers: MWA issue #1146). */
  omitMinContextSlot?: boolean
}
export const EXPERIMENTS_KEY = 'narrative-baskets:mwa-experiments:v1'

export async function loadExperiments(store: KeyValueStore): Promise<MwaExperiments> {
  try {
    const raw = await store.getItem(EXPERIMENTS_KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : null
    return v && typeof v === 'object' ? (v as MwaExperiments) : {}
  } catch {
    return {}
  }
}

export async function saveExperiments(store: KeyValueStore, x: MwaExperiments): Promise<void> {
  await store.setItem(EXPERIMENTS_KEY, JSON.stringify(x))
}

/** What signAndSend gives back. */
export interface SignAndSendResult {
  outcomes: SendOutcome[]
  wallet: StoredWallet
  /** The transactions as given to the wallet (fresh blockhash). */
  transactions: Uint8Array[]
  /** When the last of them expires, if a fresh blockhash was written. */
  lastValidBlockHeight?: number
}

/** One per transaction, in order: the signature if it was sent, otherwise why not. */
export interface SendOutcome {
  signature?: string
  error?: string
}

/**
 * The wallet didn't answer a signing request within the native module's 90 s limit (Phantom simulating
 * several swaps on a slow phone can take most of that). The wallet may still sign and send them, so
 * nothing is retried; `outcomes` holds what is known (earlier batches), the rest must be looked up on-chain.
 */
export class WalletTimeoutError extends Error {
  readonly code = 'ERROR_REQUEST_TIMEOUT'
  constructor(
    readonly outcomes: SendOutcome[],
    /** The transactions as given to the wallet (fresh blockhash), to look them up on-chain. */
    readonly transactions: Uint8Array[] = [],
    /** When the last of them expires. */
    readonly lastValidBlockHeight?: number,
  ) {
    super('The wallet took longer than 90 seconds to answer')
    this.name = 'WalletTimeoutError'
  }
}

export const STORE_KEY = 'narrative-baskets:mwa-wallet:v1'
/** One stored authorization per chain (Demo = devnet, Real = mainnet); mainnet keeps the original key. */
export const storeKey = (chain: string) => (chain === 'solana:mainnet' ? STORE_KEY : `${STORE_KEY}:${chain}`)

const PROTOCOL_ERRORS: Record<number, string> = {
  [-1]: 'ERROR_AUTHORIZATION_FAILED',
  [-2]: 'ERROR_INVALID_PAYLOADS',
  [-3]: 'ERROR_NOT_SIGNED',
  [-4]: 'ERROR_NOT_SUBMITTED',
  [-5]: 'ERROR_TOO_MANY_PAYLOADS',
  [-100]: 'ERROR_ATTEST_ORIGIN_ANDROID',
  [-32601]: 'METHOD_NOT_FOUND',
}
/** Errors after which the session is gone, or the wallet may still be working: nothing else is tried. */
const SESSION_GONE = new Set([
  'ERROR_SESSION_CLOSED',
  'ERROR_SESSION_TIMEOUT',
  'ERROR_REQUEST_TIMEOUT',
  'ERROR_ASSOCIATION_CANCELLED',
  'ERROR_WALLET_NOT_FOUND',
])

/** MWA 2 chain id -> MWA 1 cluster name. */
const LEGACY_CLUSTER: Record<string, string> = {
  'solana:mainnet': 'mainnet-beta',
  'solana:devnet': 'devnet',
  'solana:testnet': 'testnet',
}

const b58 = getBase58Decoder()
const txDecoder = getTransactionDecoder()

/** base64 (how MWA returns addresses and signatures) -> base58. */
export const base64ToBase58 = (a: string) => b58.decode(toUint8Array(a))

/** The fee payer's signature (the first one) of a signed wire transaction, base58. */
export function firstSignature(wire: Uint8Array): string {
  const sigs = Object.values(txDecoder.decode(wire).signatures)
  const s = sigs[0]
  if (!s) throw new Error('signed transaction has no signature')
  return b58.decode(s)
}

/** Name an MWA error: "ERROR_NOT_SIGNED (-3)", "ERROR_SESSION_CLOSED", or the class name. */
export function errorCode(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code
  if (typeof code === 'number') return `${PROTOCOL_ERRORS[code] ?? 'JSON_RPC_ERROR'} (${code})`
  if (typeof code === 'string') return code
  return e instanceof Error ? e.name : typeof e
}

/**
 * Give native rejections the codes lib/mwa.ts understands: JSON-RPC errors get the wallet's numeric
 * code (-1 authorization failed, -3 not signed, ...); the module's message-like codes get names.
 */
export function normalizeNativeError(e: unknown): unknown {
  if (!(e instanceof Error)) return e
  const err = e as Error & { code?: unknown; userInfo?: { jsonRpcErrorCode?: number } | null }
  const code = typeof err.code === 'string' ? err.code : ''
  let next: string | number | undefined
  if (code === 'JSON_RPC_ERROR' && typeof err.userInfo?.jsonRpcErrorCode === 'number') {
    next = err.userInfo.jsonRpcErrorCode
  } else if (/^Timed out waiting for response/i.test(code)) next = 'ERROR_REQUEST_TIMEOUT'
  else if (/^Timed out waiting for local association/i.test(code)) next = 'ERROR_SESSION_TIMEOUT'
  else if (/cancelled by user/i.test(code)) next = 'ERROR_ASSOCIATION_CANCELLED'
  // The wallet closed the websocket with our request still pending: the client library cancels it.
  else if (/CancellationException/.test(`${code} ${err.message}`)) next = 'ERROR_SESSION_CLOSED'
  if (next === undefined) return e
  return Object.assign(new Error(err.message), { code: next, data: err.userInfo ?? undefined })
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A plain sentence for the user (the technical code and message: lib/errors.ts walletError's detail). */
export function describeMwaError(e: unknown): string {
  const code = errorCode(e)
  if (code.startsWith('ERROR_AUTHORIZATION_FAILED'))
    return "The wallet didn't connect. Open the wallet, check it's on the right network (devnet in Demo mode, mainnet in Real), and try again."
  if (code.startsWith('ERROR_NOT_SIGNED')) return 'You declined in the wallet, so nothing happened.'
  if (code === 'ERROR_WALLET_NOT_FOUND')
    return 'No Solana wallet app is installed. Install one (for the demo: Fake Wallet) and try again.'
  if (code === 'ERROR_SESSION_CLOSED' || code === 'ERROR_ASSOCIATION_CANCELLED')
    return 'The wallet closed before finishing. Nothing was sent; try again.'
  if (code === 'ERROR_SESSION_TIMEOUT') return 'The wallet took too long to open. Try again.'
  if (code === 'ERROR_REQUEST_TIMEOUT') return 'The wallet took longer than 90 seconds to answer. Try again.'
  return 'The wallet ran into a problem. Please try again.'
}

/** The technical side of a wallet error: "ERROR_NOT_SIGNED (-3): declined". */
export const mwaErrorDetail = (e: unknown) => `${errorCode(e)}: ${message(e)}`

/** A display name for the wallet, from the wallet_uri_base it reported ("https://phantom.app/ul/v1"). */
export function walletName(walletUriBase?: string): string | undefined {
  const host = walletUriBase?.match(/^[a-z]+:\/\/([^/]+)/i)?.[1]?.toLowerCase() ?? ''
  if (host.includes('phantom')) return 'Phantom'
  if (host.includes('solflare')) return 'Solflare'
  if (host.includes('backpack')) return 'Backpack'
  if (host.includes('solanamobile') || host.includes('seedvault')) return 'Seed Vault'
  return undefined
}

/** Same name, uri and icon (an absent icon equals an absent icon). */
export const sameIdentity = (a: MwaIdentity | undefined, b: MwaIdentity) =>
  !!a && a.name === b.name && a.uri === b.uri && (a.icon ?? '') === (b.icon ?? '')

function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size))
  return out
}

export function createMwa(deps: MwaDeps) {
  const log = deps.log ?? ((...a: unknown[]) => console.log('[MWA]', ...a))
  const fail = (step: string, e: unknown) =>
    log(`${step} FAILED: ${errorCode(e)}: ${message(e)}`, (e as { data?: unknown })?.data ?? '')

  const KEY = storeKey(deps.chain)

  async function load(): Promise<StoredWallet | null> {
    const raw = await deps.store.getItem(KEY)
    if (!raw) return null
    let w: StoredWallet | null = null
    try {
      w = JSON.parse(raw) as StoredWallet
    } catch {}
    // An authorization for another chain or another app identity (e.g. the old, blocked onrender.com
    // one, or one stored before identities were recorded) must not be reused: forget it.
    if (w && w.chain === deps.chain && w.authToken && w.address && sameIdentity(w.identity, deps.identity)) return w
    log(`stored authorization doesn't match chain ${deps.chain} / identity ${deps.identity.uri}: clearing it`)
    await deps.store.removeItem(KEY)
    return null
  }

  async function save(result: MwaAuthorizationResult): Promise<StoredWallet> {
    const account = result.accounts[0]
    if (!account) throw new Error('The wallet authorized no account')
    const address = base64ToBase58(account.address)
    // A re-authorization keeps the account's sign-in.
    const before = await deps.store
      .getItem(KEY)
      .then((r) => (r ? (JSON.parse(r) as StoredWallet) : null))
      .catch(() => null)
    const stored: StoredWallet = {
      ...(before?.address === address && before.signedInAt ? { signedInAt: before.signedInAt } : {}),
      address,
      label: account.label ?? address,
      authToken: result.auth_token,
      chain: deps.chain,
      identity: deps.identity,
      walletUriBase: result.wallet_uri_base,
    }
    await deps.store.setItem(KEY, JSON.stringify(stored))
    return stored
  }

  /** Log and send one raw MWA request. */
  async function call<T>(session: MwaSession, method: string, params: Record<string, unknown>, shown?: unknown) {
    log(`-> ${method} ${JSON.stringify(shown ?? params)}`)
    const t0 = Date.now()
    try {
      const r = (await session.invoke(method, params)) as T
      log(`<- ${method} OK (${Date.now() - t0} ms)`)
      return r
    } catch (e) {
      fail(`${method} after ${Date.now() - t0} ms`, e)
      throw e
    }
  }

  /** `authorize` params for this session's protocol: MWA 2 takes `chain`, MWA 1 takes `cluster`. */
  function authorizeParams(session: MwaSession, authToken?: string) {
    const where =
      session.protocolVersion === 'legacy'
        ? { cluster: LEGACY_CLUSTER[deps.chain] ?? deps.chain }
        : { chain: deps.chain }
    return { identity: deps.identity, ...where, ...(authToken ? { auth_token: authToken } : {}) }
  }

  /**
   * Inside a session, with a stored token: 1. `authorize` WITH the auth_token (MWA 2 style: silent, no
   * connect prompt); 2. only for an MWA 1 wallet that refuses that, legacy `reauthorize`; 3. a fresh
   * `authorize` (the connect prompt) in the same session. If `expected` is given, the authorized
   * account must be that one.
   */
  async function authorizeIn(
    session: MwaSession,
    expected?: string,
    fresh = false,
    signIn?: { payload: Record<string, unknown>; result?: MwaSignInResult },
  ): Promise<StoredWallet> {
    const prior = fresh ? null : await load()
    if (fresh) log('experiment: visible authorize (stored token skipped)')
    const redacted = (p: Record<string, unknown>) => ({ ...p, ...(p.auth_token ? { auth_token: '<stored>' } : {}) })
    let result: MwaAuthorizationResult | undefined
    if (prior) {
      log(`silent re-authorization with the stored token (account ${prior.address})`)
      const p = authorizeParams(session, prior.authToken)
      try {
        result = await call<MwaAuthorizationResult>(session, 'authorize', p, redacted(p))
      } catch (e) {
        if (SESSION_GONE.has(errorCode(e))) throw e
      }
      if (!result && session.protocolVersion === 'legacy') {
        const p = { identity: deps.identity, auth_token: prior.authToken }
        try {
          result = await call<MwaAuthorizationResult>(session, 'reauthorize', p, redacted(p))
        } catch (e) {
          if (SESSION_GONE.has(errorCode(e))) throw e
        }
      }
      if (!result) log('the wallet refused the stored token: asking it to authorize fresh, in the same session')
    }
    // Sign In With Solana (MWA 2 only): the connect prompt also signs the server's one-time message. A wallet
    // without it ignores the payload or refuses it: then a plain authorize, in the same session.
    if (!result && signIn && session.protocolVersion === 'v1') {
      try {
        result = await call<MwaAuthorizationResult>(session, 'authorize', {
          ...authorizeParams(session),
          sign_in_payload: signIn.payload,
        })
        if (result.sign_in_result) signIn.result = result.sign_in_result
        else log('the wallet connected without Sign In With Solana (no sign_in_result)')
      } catch (e) {
        if (SESSION_GONE.has(errorCode(e))) throw e
        log('Sign In With Solana refused: falling back to a plain authorize')
      }
    }
    if (!result) result = await call<MwaAuthorizationResult>(session, 'authorize', authorizeParams(session))
    log(`authorized: ${result.accounts.length} account(s), wallet ${result.wallet_uri_base ?? '?'}`)
    const stored = await save(result)
    if (expected && stored.address !== expected) {
      throw new Error(
        `The wallet authorized ${stored.address}, but these swaps were built for ${expected}. Build them again.`,
      )
    }
    return stored
  }

  async function session<T>(name: string, run: (s: MwaSession) => Promise<T>): Promise<T> {
    log(`${name}: opening wallet session`)
    const t0 = Date.now()
    try {
      const r = await deps.openSession(async (s) => {
        log(`${name}: session open in ${Date.now() - t0} ms, protocol ${s.protocolVersion}`)
        return run(s)
      })
      log(`${name}: session closed OK, ${Date.now() - t0} ms in all`)
      return r
    } catch (e) {
      fail(`${name} session after ${Date.now() - t0} ms`, e)
      throw e
    }
  }

  async function capabilities(session: MwaSession): Promise<MwaCapabilities> {
    try {
      const raw = await call<MwaCapabilities>(session, 'get_capabilities', {})
      // MWA 2 wallets always offer sign-and-send; MWA 1 wallets say whether they do.
      const caps = session.protocolVersion === 'v1' ? { ...raw, supports_sign_and_send_transactions: true } : raw
      log(
        `getCapabilities: max_tx=${caps.max_transactions_per_request ?? '?'} ` +
          `signAndSend=${caps.supports_sign_and_send_transactions ?? '?'} features=${JSON.stringify(caps.features ?? [])}`,
      )
      return caps
    } catch (e) {
      fail('getCapabilities', e)
      return {}
    }
  }

  return {
    load,

    /**
     * Authorize (or reauthorize) in one session and remember the account. With `signInPayload` (from the
     * server), a fresh authorize also asks for Sign In With Solana; `signInResult` is the wallet's answer.
     */
    async connect(opts: { signInPayload?: Record<string, unknown> } = {}) {
      const signIn = opts.signInPayload ? { payload: opts.signInPayload } : undefined
      const wallet = await session('connect', (s) => authorizeIn(s, undefined, false, signIn))
      return { ...wallet, signInResult: (signIn as { result?: MwaSignInResult } | undefined)?.result }
    },

    /** Mark the stored account as signed in (after the server verified its Sign In With Solana). */
    async markSignedIn(address: string, at = new Date().toISOString()): Promise<StoredWallet | null> {
      const w = await load()
      if (!w || w.address !== address) return w
      const next = { ...w, signedInAt: at }
      await deps.store.setItem(KEY, JSON.stringify(next))
      return next
    },

    /** Forget the authorization locally (no wallet launch). */
    async disconnect() {
      log('disconnect: forgetting stored authorization')
      await deps.store.removeItem(KEY)
    },

    /**
     * Sign and send serialized transactions. ONE session: authorize, then signAndSendTransactions
     * (in batches of the wallet's max_transactions_per_request). If the wallet can't or won't sign-and-send,
     * the rest are signed with signTransactions in the same session and sent through RPC after it closes.
     * Re-sending a transaction is harmless: the same message signs to the same signature, and the
     * network drops duplicates.
     */
    async signAndSend(transactions: Uint8Array[], expectedAddress?: string): Promise<SignAndSendResult> {
      const wires: Uint8Array[] = transactions.map((t) => t.slice())
      const payloads = wires.map((t) => fromUint8Array(t))
      let lastValidBlockHeight: number | undefined
      /** The slot of the freshest blockhash: sent as min_context_slot (Phantom requires it, MWA issue #1146). */
      let minContextSlot: number | undefined
      const x: MwaExperiments = (await deps.experiments?.().catch(() => ({}))) ?? {}
      const on = Object.entries(x)
        .filter(([, v]) => v)
        .map(([k]) => k)
      if (on.length) log(`experiments on: ${on.join(', ')}`)

      /** Write a fresh blockhash into this batch right before it goes to the wallet. */
      async function refresh(batch: number[]) {
        if (!deps.latestBlockhash) return
        try {
          const t0 = Date.now()
          const fresh = await deps.latestBlockhash()
          // A transaction the server already co-signed (devnet demo: the treasury pays and mints) keeps its
          // blockhash: changing it would void that signature.
          const unsigned = batch.filter((i) => isUnsigned(wires[i]!))
          for (const i of unsigned) {
            wires[i] = withBlockhash(wires[i]!, fresh.blockhash)
            payloads[i] = fromUint8Array(wires[i]!)
          }
          if (unsigned.length) lastValidBlockHeight = Math.max(lastValidBlockHeight ?? 0, fresh.lastValidBlockHeight)
          if (fresh.slot !== undefined) minContextSlot = fresh.slot
          log(
            unsigned.length
              ? `fresh blockhash ${fresh.blockhash} (valid to block ${fresh.lastValidBlockHeight}) ` +
                  `written into ${unsigned.length} tx in ${Date.now() - t0} ms`
              : `${batch.length} tx already co-signed: keeping the server's blockhash (slot ${fresh.slot})`,
          )
        } catch (e) {
          fail('fresh blockhash (keeping the server one)', e)
        }
      }
      const timedOut = () => new WalletTimeoutError(outcomes, wires, lastValidBlockHeight)
      const signedForRpc: { index: number; wire: Uint8Array }[] = []
      const outcomes: SendOutcome[] = payloads.map(() => ({}))

      let timeout: WalletTimeoutError | undefined
      const wallet = await session('signAndSend', async (w) => {
        const stored = await authorizeIn(w, expectedAddress, x.visibleAuthorize)
        const caps: MwaCapabilities = x.skipCapabilities
          ? (log('experiment: get_capabilities skipped'), { supports_sign_and_send_transactions: true })
          : await capabilities(w)
        const max =
          caps.max_transactions_per_request && caps.max_transactions_per_request > 0
            ? caps.max_transactions_per_request
            : payloads.length
        let signAndSendOk = caps.supports_sign_and_send_transactions !== false && !x.signFirst
        if (x.signFirst) log('experiment: signTransactions first, then our own RPC send')
        else if (!signAndSendOk) log('wallet does not offer signAndSendTransactions: using signTransactions + RPC')

        const indices = payloads.map((_, i) => i)
        for (const batch of chunk(indices, max)) {
          await refresh(batch)
          if (signAndSendOk) {
            log(`batch: indices ${batch.join(',')}`)
            const options =
              minContextSlot !== undefined && !x.omitMinContextSlot ? { min_context_slot: minContextSlot } : undefined
            if (!options) log('WARNING: sending without min_context_slot: Phantom may never show the approval')
            try {
              const { signatures } = await call<{ signatures: string[] }>(
                w,
                'sign_and_send_transactions',
                { payloads: batch.map((i) => payloads[i]!), ...(options ? { options } : {}) },
                { payloads: `${batch.length} transaction(s)`, ...(options ? { options } : {}) },
              )
              if (signatures.length !== batch.length) {
                throw new Error(`wallet returned ${signatures.length} signatures for ${batch.length} transactions`)
              }
              batch.forEach((i, k) => (outcomes[i] = { signature: base64ToBase58(signatures[k]!) }))
              log(`signAndSendTransactions OK: ${batch.map((i) => outcomes[i]!.signature).join(', ')}`)
              continue
            } catch (e) {
              const code = errorCode(e)
              // The wallet may still be checking, signing and sending them: never ask again.
              if (code === 'ERROR_REQUEST_TIMEOUT') {
                timeout = timedOut()
                return stored
              }
              // The session is gone, or the user plainly declined a single transaction: stop here.
              if (SESSION_GONE.has(code) || (code.startsWith('ERROR_NOT_SIGNED') && batch.length === 1)) throw e
              log('falling back to signTransactions + RPC send for this and later batches')
              signAndSendOk = false
            }
          }
          log(`signTransactions: ${batch.length} tx (indices ${batch.join(',')})`)
          let signed: readonly string[]
          try {
            signed = (
              await call<{ signed_payloads: string[] }>(
                w,
                'sign_transactions',
                { payloads: batch.map((i) => payloads[i]!) },
                { payloads: `${batch.length} transaction(s)` },
              )
            ).signed_payloads
          } catch (e) {
            if (errorCode(e) === 'ERROR_REQUEST_TIMEOUT') {
              timeout = timedOut()
              return stored
            }
            throw e
          }
          if (signed.length !== batch.length) {
            throw new Error(`wallet returned ${signed.length} signed transactions for ${batch.length}`)
          }
          // Keep signatures already on the transaction (the devnet demo's treasury) if the wallet dropped them.
          batch.forEach((i, k) =>
            signedForRpc.push({ index: i, wire: mergeSignatures(wires[i]!, toUint8Array(signed[k]!), stored.address) }),
          )
          log('signTransactions OK')
        }
        return stored
      })

      for (const { index, wire } of signedForRpc) {
        const signature = firstSignature(wire)
        try {
          log(`RPC sendTransaction #${index}: ${signature}`)
          await deps.sendRaw(fromUint8Array(wire))
          outcomes[index] = { signature }
          log(`RPC sendTransaction #${index} OK`)
        } catch (e) {
          fail(`RPC sendTransaction #${index}`, e)
          outcomes[index] = { error: `the network refused it: ${message(e).slice(0, 160)}` }
        }
      }
      if (timeout) {
        log('the wallet timed out: not asking again; the app looks for these transactions on-chain')
        throw timeout
      }
      return { outcomes, wallet, transactions: wires, lastValidBlockHeight }
    },
  }
}

export type Mwa = ReturnType<typeof createMwa>
