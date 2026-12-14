import {
  address,
  Blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import { fromUint8Array, toUint8Array } from 'js-base64'
import { describe, expect, it } from 'vitest'
import { AppConfig } from '@/constants/app-config'
import { blockhashOffset } from '@/lib/blockhash'
import {
  createMwa,
  describeMwaError,
  mwaErrorDetail,
  errorCode,
  firstSignature,
  normalizeNativeError,
  sameIdentity,
  KeyValueStore,
  MwaAuthorizationResult,
  MwaCapabilities,
  MwaExperiments,
  MwaSession,
  ProtocolVersion,
  WalletTimeoutError,
  walletName,
  STORE_KEY,
  storeKey,
} from '@/lib/mwa'

const CHAIN = 'solana:mainnet'
const IDENTITY = { name: 'Narrative Baskets', uri: 'https://ayrus-creator.github.io', icon: '/icon.png' }
const OLD_IDENTITY = { name: 'Narrative Baskets', uri: 'https://narrative-baskets.onrender.com', icon: 'icon.png' }
const GITHUB_REPO_IDENTITY = { name: 'Narrative Baskets', uri: 'https://github.com/ayrus-creator/narrative-baskets' }
const KEY_A = new Uint8Array(32).fill(1)
const KEY_B = new Uint8Array(32).fill(2)
const b58 = (b: Uint8Array) => getBase58Decoder().decode(b)
const ADDR_A = b58(KEY_A)

/** A real (unsigned) v0 transaction; "signing" fills its signature slot with `fill`. */
function tx(): Uint8Array {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(ADDR_A), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: b58(new Uint8Array(32).fill(9)) as Blockhash, lastValidBlockHeight: 1n },
        m,
      ),
  )
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)))
}
const sign = (wire: Uint8Array, fill: number) => {
  const out = wire.slice()
  out.fill(fill, 1, 65)
  return out
}

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>()
  async getItem(k: string) {
    return this.data.get(k) ?? null
  }
  async setItem(k: string, v: string) {
    this.data.set(k, v)
  }
  async removeItem(k: string) {
    this.data.delete(k)
  }
}

const protocolError = (code: number, message: string) => Object.assign(new Error(message), { code })
const sessionError = (code: string, message: string) => Object.assign(new Error(message), { code })

interface FakeOptions {
  protocol?: ProtocolVersion
  /** `authorize` with an auth_token is refused. */
  tokenRefused?: boolean
  /** Legacy `reauthorize` is refused. */
  reauthorizeFails?: boolean
  account?: Uint8Array
  caps?: MwaCapabilities
  signAndSend?: (payloads: string[]) => Promise<{ signatures: string[] }>
  signTransactions?: (payloads: string[]) => Promise<{ signed_payloads: string[] }>
  /** The wallet closes the session (CancellationException in the client library) on this request. */
  closesOn?: string
  /** How the wallet treats authorize's sign_in_payload (default: ignores it). */
  signIn?: 'supported' | 'ignored' | 'refused'
}

/** A scripted wallet session; `calls` records every raw MWA request in order (sign payloads as a count). */
function fakeWallet(o: FakeOptions = {}) {
  const calls: { method: string; params?: unknown }[] = []
  /** The payloads (base64) of every signing request. */
  const payloadsSeen: string[][] = []
  /** The `options` of every sign_and_send_transactions request. */
  const optionsSeen: unknown[] = []
  let sessions = 0
  const result = (token: string): MwaAuthorizationResult => ({
    accounts: [{ address: fromUint8Array(o.account ?? KEY_A), label: 'Phantom' }],
    auth_token: token,
    wallet_uri_base: 'https://phantom.app/ul/v1',
  })
  const session: MwaSession = {
    protocolVersion: o.protocol ?? 'v1',
    async invoke(method, params) {
      const payloads = params.payloads as string[] | undefined
      calls.push({ method, params: payloads ? payloads.length : params })
      if (payloads) payloadsSeen.push(payloads)
      if (method === 'sign_and_send_transactions') optionsSeen.push(params.options)
      if (o.closesOn === method)
        // As mwa-native hands it over: the raw native error, normalized.
        throw normalizeNativeError(
          Object.assign(new Error('java.util.concurrent.CancellationException'), { code: 'EUNSPECIFIED' }),
        )
      switch (method) {
        case 'authorize':
          if (params.auth_token && o.tokenRefused) throw protocolError(-1, 'auth token not valid')
          if (params.sign_in_payload && o.signIn === 'refused') throw protocolError(-32602, 'sign in unsupported')
          if (params.sign_in_payload && o.signIn === 'supported')
            return {
              ...result('token-1'),
              sign_in_result: { address: fromUint8Array(KEY_A), signed_message: 'bXNn', signature: 'c2ln' },
            }
          return result(params.auth_token ? 'token-2' : 'token-1')
        case 'reauthorize':
          if (o.reauthorizeFails) throw protocolError(-1, 'reauthorize refused')
          return result('token-3')
        case 'get_capabilities':
          return o.caps ?? { max_transactions_per_request: 10 }
        case 'sign_and_send_transactions':
          if (o.signAndSend) return o.signAndSend(payloads!)
          return {
            signatures: payloads!.map((p) => fromUint8Array(new Uint8Array(64).fill(toUint8Array(p)[0]! + 100))),
          }
        case 'sign_transactions':
          if (o.signTransactions) return o.signTransactions(payloads!)
          return { signed_payloads: payloads!.map((p, i) => fromUint8Array(sign(toUint8Array(p), 50 + i))) }
        default:
          throw protocolError(-32601, `no ${method}`)
      }
    },
  }
  return {
    calls,
    payloadsSeen,
    optionsSeen,
    sessions: () => sessions,
    openSession: async <T>(run: (s: MwaSession) => Promise<T>) => {
      sessions++
      return run(session)
    },
  }
}

function setup(
  o: FakeOptions = {},
  sendRaw?: (b64: string) => Promise<string>,
  latestBlockhash?: () => Promise<{ blockhash: string; lastValidBlockHeight: number; slot?: number }>,
  experiments?: MwaExperiments,
) {
  const w = fakeWallet(o)
  const store = new MemoryStore()
  const logs: string[] = []
  const sent: string[] = []
  const mwa = createMwa({
    openSession: w.openSession,
    store,
    chain: CHAIN,
    identity: IDENTITY,
    sendRaw:
      sendRaw ??
      (async (b64) => {
        sent.push(b64)
        return firstSignature(toUint8Array(b64))
      }),
    log: (...a) => logs.push(a.map(String).join(' ')),
    latestBlockhash,
    ...(experiments ? { experiments: async () => experiments } : {}),
  })
  return { ...w, store, logs, sent, mwa }
}

describe('MWA connect', () => {
  const PAYLOAD = {
    domain: 'ayrus-creator.github.io',
    statement: 'Sign in',
    uri: 'https://ayrus-creator.github.io',
    nonce: 'n1',
  }

  it('Sign In With Solana: the connect prompt carries sign_in_payload and returns the signed result', async () => {
    const t = setup({ signIn: 'supported' })
    const w = await t.mwa.connect({ signInPayload: PAYLOAD })
    expect(t.calls).toEqual([
      { method: 'authorize', params: { identity: IDENTITY, chain: CHAIN, sign_in_payload: PAYLOAD } },
    ])
    expect(w).toMatchObject({ address: ADDR_A, signInResult: { signed_message: 'bXNn', signature: 'c2ln' } })
    // Marked signed in after the server verified it; kept across a silent re-authorization.
    await t.mwa.markSignedIn(ADDR_A, '2026-12-14T00:00:00.000Z')
    await t.mwa.connect()
    expect(await t.mwa.load()).toMatchObject({ signedInAt: '2026-12-14T00:00:00.000Z', authToken: 'token-2' })
  })

  it('Sign In With Solana: a wallet that refuses it gets a plain authorize in the same session', async () => {
    const t = setup({ signIn: 'refused' })
    const w = await t.mwa.connect({ signInPayload: PAYLOAD })
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'authorize'])
    expect(t.calls[1]).toEqual({ method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } })
    expect(t.sessions()).toBe(1)
    expect(w.signInResult).toBeUndefined()
    expect(w.address).toBe(ADDR_A)
  })

  it('Sign In With Solana: a wallet that ignores it just connects; MWA 1 wallets are never asked', async () => {
    const t = setup({ signIn: 'ignored' })
    expect((await t.mwa.connect({ signInPayload: PAYLOAD })).signInResult).toBeUndefined()
    expect(t.calls).toHaveLength(1)
    const legacy = setup({ protocol: 'legacy', signIn: 'supported' })
    await legacy.mwa.connect({ signInPayload: PAYLOAD })
    expect(legacy.calls[0]!.params).not.toHaveProperty('sign_in_payload')
  })

  it('authorizes fresh on mainnet with the identity, and stores the account and token', async () => {
    const t = setup()
    const w = await t.mwa.connect()
    expect(w).toMatchObject({ address: ADDR_A, authToken: 'token-1', chain: CHAIN, label: 'Phantom' })
    expect(t.calls).toEqual([{ method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } }])
    expect(JSON.parse(t.store.data.get(STORE_KEY)!)).toMatchObject({ address: ADDR_A, authToken: 'token-1' })
    expect(await t.mwa.load()).toMatchObject({ address: ADDR_A })
    expect(t.logs.some((l) => l.includes('<- authorize OK'))).toBe(true)
  })

  it('next time, authorizes silently WITH the stored token (MWA 2 style), never `reauthorize`', async () => {
    const t = setup()
    await t.mwa.connect()
    await t.mwa.connect()
    expect(t.calls[1]).toEqual({
      method: 'authorize',
      params: { identity: IDENTITY, chain: CHAIN, auth_token: 'token-1' },
    })
    expect(t.calls.map((c) => c.method)).not.toContain('reauthorize')
    expect((await t.mwa.load())!.authToken).toBe('token-2')
    // The token never reaches the logs.
    expect(t.logs.join('\n')).not.toContain('token-1')
  })

  it('on an MWA 1 wallet: authorize with the token (cluster), then legacy reauthorize, then fresh', async () => {
    const t = setup({ protocol: 'legacy', tokenRefused: true, reauthorizeFails: true })
    await t.mwa.connect()
    await t.mwa.connect()
    expect(t.calls.slice(1)).toEqual([
      { method: 'authorize', params: { identity: IDENTITY, cluster: 'mainnet-beta', auth_token: 'token-1' } },
      { method: 'reauthorize', params: { identity: IDENTITY, auth_token: 'token-1' } },
      { method: 'authorize', params: { identity: IDENTITY, cluster: 'mainnet-beta' } },
    ])
  })

  it('on an MWA 1 wallet, a working legacy reauthorize avoids the connect prompt', async () => {
    const t = setup({ protocol: 'legacy', tokenRefused: true })
    await t.mwa.connect()
    await t.mwa.connect()
    expect(t.calls.slice(1).map((c) => c.method)).toEqual(['authorize', 'reauthorize'])
    expect((await t.mwa.load())!.authToken).toBe('token-3')
  })

  it('falls back to a fresh authorize in the same session when the token is refused, and logs the error', async () => {
    const t = setup({ tokenRefused: true })
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'stale', chain: CHAIN, identity: IDENTITY }),
    )
    await t.mwa.connect()
    expect(t.sessions()).toBe(1)
    expect(t.calls).toEqual([
      { method: 'authorize', params: { identity: IDENTITY, chain: CHAIN, auth_token: 'stale' } },
      { method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } },
    ])
    expect(
      t.logs.some((l) =>
        /authorize after \d+ ms FAILED: ERROR_AUTHORIZATION_FAILED \(-1\): auth token not valid/.test(l),
      ),
    ).toBe(true)
  })

  it('ignores a stored authorization for another chain', async () => {
    const t = setup()
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'd', chain: 'solana:devnet', identity: IDENTITY }),
    )
    expect(await t.mwa.load()).toBeNull()
    await t.mwa.connect()
    expect(t.calls.map((c) => c.method)).toEqual(['authorize'])
  })

  it('clears an authorization stored for another identity (the blocked onrender.com one) and authorizes fresh', async () => {
    const t = setup()
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'old', chain: CHAIN, identity: OLD_IDENTITY }),
    )
    expect(await t.mwa.load()).toBeNull()
    expect(t.store.data.has(STORE_KEY)).toBe(false)
    await t.mwa.connect()
    expect(t.calls).toEqual([{ method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } }])
    expect(JSON.parse(t.store.data.get(STORE_KEY)!).identity).toEqual(IDENTITY)
  })

  it('clears an authorization issued to the unverified github.com identity', async () => {
    const t = setup()
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'gh', chain: CHAIN, identity: GITHUB_REPO_IDENTITY }),
    )
    expect(await t.mwa.load()).toBeNull()
    expect(t.store.data.has(STORE_KEY)).toBe(false)
  })

  it('clears an authorization stored before identities were recorded', async () => {
    const t = setup()
    await t.store.setItem(STORE_KEY, JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'old', chain: CHAIN }))
    expect(await t.mwa.load()).toBeNull()
    expect(t.store.data.has(STORE_KEY)).toBe(false)
  })

  it('signing never sends a token issued to another identity', async () => {
    const t = setup()
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'old', chain: CHAIN, identity: OLD_IDENTITY }),
    )
    await t.mwa.signAndSend([tx()], ADDR_A)
    expect(t.calls[0]).toEqual({ method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } })
  })

  it('disconnect forgets the authorization without opening the wallet', async () => {
    const t = setup()
    await t.mwa.connect()
    await t.mwa.disconnect()
    expect(await t.mwa.load()).toBeNull()
    expect(t.sessions()).toBe(1)
  })
})

describe('MWA signAndSend', () => {
  const txs = () => [tx(), tx(), tx()]

  it('authorizes and signs-and-sends every transaction in ONE session', async () => {
    const t = setup()
    await t.mwa.connect()
    const { outcomes } = await t.mwa.signAndSend(txs(), ADDR_A)
    expect(t.sessions()).toBe(2)
    expect(t.calls.slice(1).map((c) => c.method)).toEqual([
      'authorize',
      'get_capabilities',
      'sign_and_send_transactions',
    ])
    expect(t.calls[1]!.params).toMatchObject({ auth_token: 'token-1' })
    expect(t.calls.at(-1)!.params).toBe(3)
    expect(outcomes).toHaveLength(3)
    // base64 signatures come back base58.
    expect(outcomes[0]!.signature).toBe(b58(new Uint8Array(64).fill(tx()[0]! + 100)))
    expect(t.sent).toEqual([])
  })

  it('authorizes fresh inside the signing session when nothing is stored', async () => {
    const t = setup()
    await t.mwa.signAndSend(txs())
    expect(t.sessions()).toBe(1)
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'get_capabilities', 'sign_and_send_transactions'])
  })

  it("batches to the wallet's max_transactions_per_request inside the same session", async () => {
    const t = setup({ caps: { max_transactions_per_request: 2, supports_sign_and_send_transactions: true } })
    const { outcomes } = await t.mwa.signAndSend(txs())
    expect(t.sessions()).toBe(1)
    expect(t.calls.filter((c) => c.method === 'sign_and_send_transactions').map((c) => c.params)).toEqual([2, 1])
    expect(outcomes.every((o) => o.signature)).toBe(true)
  })

  it('falls back to signTransactions + RPC when signAndSendTransactions fails for several', async () => {
    const t = setup({ signAndSend: async () => Promise.reject(protocolError(-4, 'not submitted')) })
    const wires = txs()
    const { outcomes } = await t.mwa.signAndSend(wires)
    expect(t.sessions()).toBe(1)
    expect(t.calls.map((c) => c.method)).toEqual([
      'authorize',
      'get_capabilities',
      'sign_and_send_transactions',
      'sign_transactions',
    ])
    expect(t.sent).toHaveLength(3)
    expect(outcomes.map((o) => o.signature)).toEqual([0, 1, 2].map((i) => b58(new Uint8Array(64).fill(50 + i))))
    expect(
      t.logs.some((l) => /sign_and_send_transactions after \d+ ms FAILED: ERROR_NOT_SUBMITTED \(-4\)/.test(l)),
    ).toBe(true)
  })

  it('uses signTransactions + RPC straight away when an MWA 1 wallet says it cannot sign-and-send', async () => {
    const t = setup({
      protocol: 'legacy',
      caps: { max_transactions_per_request: 10, supports_sign_and_send_transactions: false },
    })
    await t.mwa.signAndSend(txs())
    expect(t.calls.map((c) => c.method)).not.toContain('sign_and_send_transactions')
    expect(t.sent).toHaveLength(3)
  })

  it('keeps batches already sent when a later batch falls back', async () => {
    let n = 0
    const t = setup({
      caps: { max_transactions_per_request: 2, supports_sign_and_send_transactions: true },
      signAndSend: async (p) => {
        if (n++ === 0) return { signatures: p.map(() => fromUint8Array(new Uint8Array(64).fill(7))) }
        throw protocolError(-2, 'invalid payloads')
      },
    })
    const { outcomes } = await t.mwa.signAndSend(txs())
    expect(outcomes[0]!.signature).toBe(b58(new Uint8Array(64).fill(7)))
    expect(outcomes[2]!.signature).toBe(b58(new Uint8Array(64).fill(50)))
    expect(t.sent).toHaveLength(1)
  })

  it('reports a transaction the RPC refused, and still sends the others', async () => {
    let i = 0
    const t = setup({ protocol: 'legacy', caps: { supports_sign_and_send_transactions: false } }, async (b64) => {
      if (i++ === 1) throw new Error('Blockhash not found')
      return firstSignature(toUint8Array(b64))
    })
    const { outcomes } = await t.mwa.signAndSend(txs())
    expect(outcomes[0]!.signature).toBeTruthy()
    expect(outcomes[1]).toEqual({ error: 'the network refused it: Blockhash not found' })
    expect(outcomes[2]!.signature).toBeTruthy()
  })

  it('does not re-prompt when the user declines a single transaction', async () => {
    const t = setup({ signAndSend: async () => Promise.reject(protocolError(-3, 'User declined')) })
    await expect(t.mwa.signAndSend([tx()])).rejects.toThrow('User declined')
    expect(t.calls.map((c) => c.method)).not.toContain('sign_transactions')
  })

  it('does not fall back when the wallet session closed', async () => {
    const t = setup({ signAndSend: async () => Promise.reject(sessionError('ERROR_SESSION_CLOSED', 'closed')) })
    await expect(t.mwa.signAndSend(txs())).rejects.toThrow('closed')
    expect(t.calls.map((c) => c.method)).not.toContain('sign_transactions')
  })

  it('on a request timeout: no fallback, no second prompt; signals the app to look on-chain', async () => {
    const timeout = () => Promise.reject(sessionError('ERROR_REQUEST_TIMEOUT', 'Timed out waiting for response'))
    const t = setup({ signAndSend: timeout })
    const err = await t.mwa.signAndSend(txs()).catch((e) => e)
    expect(err).toBeInstanceOf(WalletTimeoutError)
    expect((err as WalletTimeoutError).outcomes).toEqual([{}, {}, {}])
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'get_capabilities', 'sign_and_send_transactions'])
    expect(describeMwaError(err)).toMatch(/longer than 90 seconds/)
  })

  it('on a timeout in a later batch, keeps what earlier batches sent', async () => {
    let n = 0
    const t = setup({
      caps: { max_transactions_per_request: 2 },
      signAndSend: async (p) => {
        if (n++ === 0) return { signatures: p.map(() => fromUint8Array(new Uint8Array(64).fill(7))) }
        throw sessionError('ERROR_REQUEST_TIMEOUT', 'Timed out waiting for response')
      },
    })
    const err = (await t.mwa.signAndSend(txs()).catch((e) => e)) as WalletTimeoutError
    expect(err.outcomes.map((o) => !!o.signature)).toEqual([true, true, false])
  })

  it('on a timeout while signing for RPC, still sends what was already signed', async () => {
    let n = 0
    const t = setup({
      caps: { max_transactions_per_request: 2, supports_sign_and_send_transactions: false },
      protocol: 'legacy',
      signTransactions: async (p) => {
        if (n++ === 0) return { signed_payloads: p.map((x) => fromUint8Array(sign(toUint8Array(x), 60))) }
        throw sessionError('ERROR_REQUEST_TIMEOUT', 'Timed out waiting for response')
      },
    })
    const err = (await t.mwa.signAndSend(txs()).catch((e) => e)) as WalletTimeoutError
    expect(err).toBeInstanceOf(WalletTimeoutError)
    expect(t.sent).toHaveLength(2)
    expect(err.outcomes.map((o) => !!o.signature)).toEqual([true, true, false])
  })

  it('refuses when the wallet authorizes a different account than the swaps were built for', async () => {
    const t = setup({ account: KEY_B })
    await expect(t.mwa.signAndSend(txs(), ADDR_A)).rejects.toThrow(/built for/)
    expect(t.calls.map((c) => c.method)).toEqual(['authorize'])
  })
})

describe('fresh blockhash inside the session', () => {
  const blockhashOf = (b64: string) => {
    const wire = toUint8Array(b64)
    const at = blockhashOffset(wire)
    return b58(wire.subarray(at, at + 32))
  }
  const hash = (n: number) => b58(new Uint8Array(32).fill(n))
  /** A blockhash source: 11, 12, 13, ... valid to 1000, 1001, ... */
  const source = () => {
    let n = 10
    return async () => ({ blockhash: hash(++n), lastValidBlockHeight: 989 + n })
  }

  it('writes a fresh blockhash into every transaction right before the signing request', async () => {
    const t = setup({}, undefined, source())
    const r = await t.mwa.signAndSend([tx(), tx()])
    expect(t.payloadsSeen[0]!.map(blockhashOf)).toEqual([hash(11), hash(11)])
    expect(r.transactions.map((w) => blockhashOf(fromUint8Array(w)))).toEqual([hash(11), hash(11)])
    expect(r.lastValidBlockHeight).toBe(1000)
    expect(t.logs.some((l) => l.includes('fresh blockhash'))).toBe(true)
  })

  it('takes a new one per batch, but never changes a batch the wallet already saw', async () => {
    let n = 0
    const t = setup(
      {
        caps: { max_transactions_per_request: 2 },
        signAndSend: async (p) => {
          if (n++ === 0) throw protocolError(-4, 'not submitted')
          return { signatures: p.map(() => fromUint8Array(new Uint8Array(64).fill(7))) }
        },
      },
      undefined,
      source(),
    )
    const r = await t.mwa.signAndSend([tx(), tx(), tx()])
    // Batch 1: sign_and_send (fails) then sign_transactions with the SAME blockhash; batch 2: a new one.
    expect(t.calls.filter((c) => /^sign_/.test(c.method)).map((c) => c.method)).toEqual([
      'sign_and_send_transactions',
      'sign_transactions',
      'sign_transactions',
    ])
    expect(t.payloadsSeen.map((p) => p.map(blockhashOf))).toEqual([
      [hash(11), hash(11)],
      [hash(11), hash(11)],
      [hash(12)],
    ])
    expect(r.lastValidBlockHeight).toBe(1001)
  })

  it('keeps the server blockhash if a fresh one cannot be fetched', async () => {
    const t = setup({}, undefined, async () => Promise.reject(new Error('rpc down')))
    const r = await t.mwa.signAndSend([tx()])
    expect(blockhashOf(t.payloadsSeen[0]![0]!)).toBe(b58(new Uint8Array(32).fill(9)))
    expect(r.lastValidBlockHeight).toBeUndefined()
    expect(t.logs.some((l) => l.includes('fresh blockhash (keeping the server one) FAILED'))).toBe(true)
  })

  it('on a timeout, hands back the transactions as the wallet got them, for the on-chain lookup', async () => {
    const t = setup(
      { signAndSend: () => Promise.reject(sessionError('ERROR_REQUEST_TIMEOUT', 'Timed out')) },
      undefined,
      source(),
    )
    const err = (await t.mwa.signAndSend([tx()]).catch((e) => e)) as WalletTimeoutError
    expect(err).toBeInstanceOf(WalletTimeoutError)
    expect(blockhashOf(fromUint8Array(err.transactions[0]!))).toBe(hash(11))
    expect(err.lastValidBlockHeight).toBe(1000)
  })
})

describe('MWA helpers', () => {
  it('compares identities by name, uri and icon', () => {
    expect(sameIdentity(IDENTITY, { ...IDENTITY })).toBe(true)
    expect(sameIdentity(OLD_IDENTITY, IDENTITY)).toBe(false)
    expect(sameIdentity({ ...IDENTITY, icon: 'a.png' }, IDENTITY)).toBe(false)
    expect(sameIdentity(undefined, IDENTITY)).toBe(false)
  })

  it('the app identity is the verified GitHub Pages site with its icon; the API stays on Render', () => {
    expect(AppConfig.identity).toEqual({
      name: 'Narrative Baskets',
      uri: 'https://ayrus-creator.github.io',
      icon: '/icon.png',
    })
    expect(AppConfig.apiUrl).toBe(
      process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || 'https://narrative-baskets.onrender.com',
    )
  })

  it('names the wallet from the wallet_uri_base it reported', () => {
    expect(walletName('https://phantom.app/ul/v1')).toBe('Phantom')
    expect(walletName('https://solflare.com/ul/v1')).toBe('Solflare')
    expect(walletName(undefined)).toBeUndefined()
    expect(walletName('https://example.com')).toBeUndefined()
  })

  it('reads the fee payer signature from a signed wire transaction', () => {
    expect(firstSignature(sign(tx(), 3))).toBe(b58(new Uint8Array(64).fill(3)))
  })

  it('describes wallet errors with their code', () => {
    expect(describeMwaError(protocolError(-1, 'declined'))).toMatch(/didn't connect/)
    expect(describeMwaError(sessionError('ERROR_WALLET_NOT_FOUND', 'x'))).toMatch(/No Solana wallet/)
    expect(describeMwaError(protocolError(-32601, 'nope'))).toBe('The wallet ran into a problem. Please try again.')
    expect(mwaErrorDetail(protocolError(-32601, 'nope'))).toBe('METHOD_NOT_FOUND (-32601): nope')
  })
})

describe('native error mapping', () => {
  const native = (code: string, message: string, userInfo?: unknown) =>
    Object.assign(new Error(message), { code, userInfo })

  it("gives JSON-RPC errors the wallet's numeric code", () => {
    const e = normalizeNativeError(native('JSON_RPC_ERROR', 'declined', { jsonRpcErrorCode: -3 }))
    expect(errorCode(e)).toBe('ERROR_NOT_SIGNED (-3)')
  })

  it('names the 90 s request timeout, the association timeout and a cancelled association', () => {
    expect(errorCode(normalizeNativeError(native('Timed out waiting for response', 'x')))).toBe('ERROR_REQUEST_TIMEOUT')
    expect(errorCode(normalizeNativeError(native('Timed out waiting for local association to be ready', 'x')))).toBe(
      'ERROR_SESSION_TIMEOUT',
    )
    expect(
      errorCode(normalizeNativeError(native('Session not established: Local association cancelled by user', 'x'))),
    ).toBe('ERROR_ASSOCIATION_CANCELLED')
  })

  it('leaves other errors alone', () => {
    const e = native('ERROR_WALLET_NOT_FOUND', 'none')
    expect(normalizeNativeError(e)).toBe(e)
  })
})

describe('Phantom: min_context_slot, closed sessions and the Wallet test experiments', () => {
  const fresh = async () => ({ blockhash: b58(new Uint8Array(32).fill(9)), lastValidBlockHeight: 500, slot: 4242 })

  it("sends min_context_slot (the fresh blockhash's slot): Phantom never answers without it (MWA #1146)", async () => {
    const t = setup({}, undefined, fresh)
    await t.mwa.signAndSend([tx()])
    expect(t.optionsSeen).toEqual([{ min_context_slot: 4242 }])
  })

  it('logs a warning when there is no slot to send', async () => {
    const t = setup()
    await t.mwa.signAndSend([tx()])
    expect(t.optionsSeen).toEqual([undefined])
    expect(t.logs.some((l) => l.includes('WARNING: sending without min_context_slot'))).toBe(true)
  })

  it('a CancellationException means the wallet closed the session: no sign_transactions fallback', async () => {
    const t = setup({ closesOn: 'sign_and_send_transactions' }, undefined, fresh)
    await expect(t.mwa.signAndSend([tx()])).rejects.toMatchObject({ code: 'ERROR_SESSION_CLOSED' })
    expect(t.calls.map((c) => c.method)).not.toContain('sign_transactions')
  })

  it('normalizeNativeError maps the native CancellationException to ERROR_SESSION_CLOSED', () => {
    const e = Object.assign(new Error('java.util.concurrent.CancellationException'), { code: 'EUNSPECIFIED' })
    expect(errorCode(normalizeNativeError(e))).toBe('ERROR_SESSION_CLOSED')
  })

  it('visibleAuthorize: a fresh authorize without the stored token, even when one is stored', async () => {
    const t = setup({}, undefined, fresh, { visibleAuthorize: true })
    await t.mwa.connect()
    t.calls.length = 0
    await t.mwa.signAndSend([tx()])
    expect(t.calls[0]).toEqual({ method: 'authorize', params: { identity: IDENTITY, chain: CHAIN } })
    expect(t.logs.some((l) => l.includes('experiment: visible authorize'))).toBe(true)
  })

  it('skipCapabilities: the signing request comes right after authorize', async () => {
    const t = setup({}, undefined, fresh, { skipCapabilities: true })
    await t.mwa.signAndSend([tx(), tx()])
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'sign_and_send_transactions'])
  })

  it('signFirst: sign_transactions, then our own RPC send', async () => {
    const t = setup({}, undefined, fresh, { signFirst: true })
    const r = await t.mwa.signAndSend([tx()])
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'get_capabilities', 'sign_transactions'])
    expect(t.sent).toHaveLength(1)
    expect(r.outcomes[0]!.signature).toBeTruthy()
  })

  it('omitMinContextSlot: the old request, for comparison', async () => {
    const t = setup({}, undefined, fresh, { omitMinContextSlot: true })
    await t.mwa.signAndSend([tx()])
    expect(t.optionsSeen).toEqual([undefined])
  })
})

describe('MWA: Demo mode (devnet, server co-signed transactions)', () => {
  const slotOf = 777
  const fresh = async () => ({ blockhash: b58(new Uint8Array(32).fill(5)), lastValidBlockHeight: 900, slot: slotOf })

  it("never rewrites the blockhash of a co-signed transaction (that would void the treasury's signature)", async () => {
    const t = setup({}, undefined, fresh)
    const coSigned = sign(tx(), 3)
    await t.mwa.signAndSend([coSigned])
    expect([...toUint8Array(t.payloadsSeen[0]![0]!)]).toEqual([...coSigned])
    // min_context_slot is still sent.
    expect(t.optionsSeen).toEqual([{ min_context_slot: slotOf }])
    expect(t.logs.some((l) => l.includes('already co-signed'))).toBe(true)
  })

  it('stores one authorization per chain: switching to devnet keeps the mainnet one', async () => {
    expect(storeKey('solana:mainnet')).toBe(STORE_KEY)
    expect(storeKey('solana:devnet')).toBe(`${STORE_KEY}:solana:devnet`)
    const store = new MemoryStore()
    const mainnet = { address: ADDR_A, label: 'A', authToken: 't', chain: CHAIN, identity: IDENTITY }
    await store.setItem(STORE_KEY, JSON.stringify(mainnet))
    const devnet = createMwa({
      openSession: fakeWallet().openSession,
      store,
      chain: 'solana:devnet',
      identity: IDENTITY,
      sendRaw: async () => '',
      log: () => {},
    })
    expect(await devnet.load()).toBeNull()
    expect(JSON.parse((await store.getItem(STORE_KEY))!)).toEqual(mainnet)
  })
})
