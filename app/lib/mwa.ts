/**
 * Mobile Wallet Adapter, used directly (no Seeker Connect wrapper): every wallet request runs in ONE
 * `transact()` session that first authorizes (reusing the stored auth token when there is one) and then
 * does the work. Works with any MWA wallet: Phantom, Solflare, Seed Vault on Seeker.
 *
 * Every step and every error is logged to the Metro console with the `[MWA]` prefix.
 *
 * The logic takes its native pieces (transact, storage, RPC send) as arguments so it can be tested.
 */
import { getBase58Decoder, getTransactionDecoder } from '@solana/kit'
import { fromUint8Array, toUint8Array } from 'js-base64'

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
}
export interface MwaCapabilities {
  max_transactions_per_request?: number
  features?: readonly string[]
  supports_sign_and_send_transactions?: boolean
}
export interface MwaWallet {
  authorize(params: { chain: string; identity: MwaIdentity; auth_token?: string }): Promise<MwaAuthorizationResult>
  getCapabilities(): Promise<MwaCapabilities>
  signAndSendTransactions(params: {
    payloads: string[]
    options?: { commitment?: string; wait_for_commitment_to_send_next_transaction?: boolean }
  }): Promise<{ signatures: readonly string[] }>
  signTransactions(params: { payloads: string[] }): Promise<{ signed_payloads: readonly string[] }>
}
export type MwaTransact = <T>(callback: (wallet: MwaWallet) => Promise<T>) => Promise<T>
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
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface MwaDeps {
  transact: MwaTransact
  store: KeyValueStore
  chain: string
  identity: MwaIdentity
  /** Send a signed wire transaction (base64) through RPC; resolves to its signature. */
  sendRaw: (base64: string) => Promise<string>
  log?: (...args: unknown[]) => void
}

/** One per transaction, in order: the signature if it was sent, otherwise why not. */
export interface SendOutcome {
  signature?: string
  error?: string
}

export const STORE_KEY = 'narrative-baskets:mwa-wallet:v1'

const PROTOCOL_ERRORS: Record<number, string> = {
  [-1]: 'ERROR_AUTHORIZATION_FAILED',
  [-2]: 'ERROR_INVALID_PAYLOADS',
  [-3]: 'ERROR_NOT_SIGNED',
  [-4]: 'ERROR_NOT_SUBMITTED',
  [-5]: 'ERROR_TOO_MANY_PAYLOADS',
  [-100]: 'ERROR_ATTEST_ORIGIN_ANDROID',
  [-32601]: 'METHOD_NOT_FOUND',
}
/** Errors after which the session is gone: no fallback can run in it. */
const SESSION_GONE = new Set([
  'ERROR_SESSION_CLOSED',
  'ERROR_SESSION_TIMEOUT',
  'ERROR_ASSOCIATION_CANCELLED',
  'ERROR_WALLET_NOT_FOUND',
])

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

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A sentence for the user, keeping the wallet's own words. */
export function describeMwaError(e: unknown): string {
  const code = errorCode(e)
  const raw = message(e)
  if (code.startsWith('ERROR_AUTHORIZATION_FAILED'))
    return `The wallet didn't authorize the app (${raw}). Open the wallet, make sure it's on mainnet, and try again.`
  if (code.startsWith('ERROR_NOT_SIGNED')) return `The wallet didn't sign (${raw}).`
  if (code === 'ERROR_WALLET_NOT_FOUND') return 'No Solana wallet app that supports Mobile Wallet Adapter is installed.'
  if (code === 'ERROR_SESSION_CLOSED' || code === 'ERROR_ASSOCIATION_CANCELLED')
    return `The wallet closed before finishing (${raw}).`
  if (code === 'ERROR_SESSION_TIMEOUT') return 'The wallet took too long to answer. Try again.'
  return `${raw} [${code}]`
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

  async function load(): Promise<StoredWallet | null> {
    const raw = await deps.store.getItem(STORE_KEY)
    if (!raw) return null
    let w: StoredWallet | null = null
    try {
      w = JSON.parse(raw) as StoredWallet
    } catch {}
    // An authorization for another chain or another app identity (e.g. the old, blocked onrender.com
    // one, or one stored before identities were recorded) must not be reused: forget it.
    if (w && w.chain === deps.chain && w.authToken && w.address && sameIdentity(w.identity, deps.identity)) return w
    log(`stored authorization doesn't match chain ${deps.chain} / identity ${deps.identity.uri}: clearing it`)
    await deps.store.removeItem(STORE_KEY)
    return null
  }

  async function save(result: MwaAuthorizationResult): Promise<StoredWallet> {
    const account = result.accounts[0]
    if (!account) throw new Error('The wallet authorized no account')
    const address = base64ToBase58(account.address)
    const stored: StoredWallet = {
      address,
      label: account.label ?? address,
      authToken: result.auth_token,
      chain: deps.chain,
      identity: deps.identity,
      walletUriBase: result.wallet_uri_base,
    }
    await deps.store.setItem(STORE_KEY, JSON.stringify(stored))
    return stored
  }

  /**
   * Inside a session: reauthorize with the stored token (MWA 2: authorize with auth_token; the library
   * sends `reauthorize` to legacy wallets), and if the wallet refuses it, authorize fresh in the same
   * session. If `expected` is given, the authorized account must be that one.
   */
  async function authorizeIn(wallet: MwaWallet, expected?: string): Promise<StoredWallet> {
    const prior = await load()
    const base = { chain: deps.chain, identity: deps.identity }
    let result: MwaAuthorizationResult | undefined
    if (prior) {
      log(`reauthorize: chain=${deps.chain} account=${prior.address}`)
      try {
        result = await wallet.authorize({ ...base, auth_token: prior.authToken })
        log('reauthorize OK')
      } catch (e) {
        fail('reauthorize', e)
        if (SESSION_GONE.has(errorCode(e))) throw e
        log('falling back to a fresh authorize in the same session')
      }
    }
    if (!result) {
      log(`authorize: chain=${deps.chain} identity=${JSON.stringify(deps.identity)}`)
      try {
        result = await wallet.authorize(base)
      } catch (e) {
        fail('authorize', e)
        throw e
      }
      log(`authorize OK: ${result.accounts.length} account(s)`)
    }
    const stored = await save(result)
    if (expected && stored.address !== expected) {
      throw new Error(
        `The wallet authorized ${stored.address}, but these swaps were built for ${expected}. Build them again.`,
      )
    }
    return stored
  }

  async function session<T>(name: string, run: (wallet: MwaWallet) => Promise<T>): Promise<T> {
    log(`${name}: opening wallet session`)
    try {
      const r = await deps.transact(run)
      log(`${name}: session closed OK`)
      return r
    } catch (e) {
      fail(`${name} session`, e)
      throw e
    }
  }

  async function capabilities(wallet: MwaWallet): Promise<MwaCapabilities> {
    try {
      const caps = await wallet.getCapabilities()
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

    /** Authorize (or reauthorize) in one session and remember the account. */
    connect: () => session('connect', (wallet) => authorizeIn(wallet)),

    /** Forget the authorization locally (no wallet launch). */
    async disconnect() {
      log('disconnect: forgetting stored authorization')
      await deps.store.removeItem(STORE_KEY)
    },

    /**
     * Sign and send serialized transactions. ONE session: authorize, then signAndSendTransactions
     * (in batches of the wallet's max_transactions_per_request). If the wallet can't or won't sign-and-send,
     * the rest are signed with signTransactions in the same session and sent through RPC after it closes.
     * Re-sending a transaction is harmless: the same message signs to the same signature, and the
     * network drops duplicates.
     */
    async signAndSend(
      transactions: Uint8Array[],
      expectedAddress?: string,
    ): Promise<{ outcomes: SendOutcome[]; wallet: StoredWallet }> {
      const payloads = transactions.map((t) => fromUint8Array(t))
      const signedForRpc: { index: number; wire: Uint8Array }[] = []
      const outcomes: SendOutcome[] = payloads.map(() => ({}))

      const wallet = await session('signAndSend', async (w) => {
        const stored = await authorizeIn(w, expectedAddress)
        const caps = await capabilities(w)
        const max =
          caps.max_transactions_per_request && caps.max_transactions_per_request > 0
            ? caps.max_transactions_per_request
            : payloads.length
        // MWA 2 wallets always offer it (the library reports true); legacy wallets say so themselves.
        let signAndSendOk = caps.supports_sign_and_send_transactions !== false
        if (!signAndSendOk) log('wallet does not offer signAndSendTransactions: using signTransactions + RPC')

        const indices = payloads.map((_, i) => i)
        for (const batch of chunk(indices, max)) {
          if (signAndSendOk) {
            log(`signAndSendTransactions: ${batch.length} tx (indices ${batch.join(',')})`)
            try {
              const { signatures } = await w.signAndSendTransactions({
                payloads: batch.map((i) => payloads[i]!),
              })
              if (signatures.length !== batch.length) {
                throw new Error(`wallet returned ${signatures.length} signatures for ${batch.length} transactions`)
              }
              batch.forEach((i, k) => (outcomes[i] = { signature: base64ToBase58(signatures[k]!) }))
              log(`signAndSendTransactions OK: ${batch.map((i) => outcomes[i]!.signature).join(', ')}`)
              continue
            } catch (e) {
              fail('signAndSendTransactions', e)
              const code = errorCode(e)
              // The session is gone, or the user plainly declined a single transaction: stop here.
              if (SESSION_GONE.has(code) || (code.startsWith('ERROR_NOT_SIGNED') && batch.length === 1)) throw e
              log('falling back to signTransactions + RPC send for this and later batches')
              signAndSendOk = false
            }
          }
          log(`signTransactions: ${batch.length} tx (indices ${batch.join(',')})`)
          let signed: readonly string[]
          try {
            signed = (await w.signTransactions({ payloads: batch.map((i) => payloads[i]!) })).signed_payloads
          } catch (e) {
            fail('signTransactions', e)
            throw e
          }
          if (signed.length !== batch.length) {
            throw new Error(`wallet returned ${signed.length} signed transactions for ${batch.length}`)
          }
          batch.forEach((i, k) => signedForRpc.push({ index: i, wire: toUint8Array(signed[k]!) }))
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
      return { outcomes, wallet }
    },
  }
}

export type Mwa = ReturnType<typeof createMwa>
