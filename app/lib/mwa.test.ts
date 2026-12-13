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
import {
  createMwa,
  describeMwaError,
  firstSignature,
  sameIdentity,
  KeyValueStore,
  MwaAuthorizationResult,
  MwaCapabilities,
  MwaWallet,
  STORE_KEY,
} from '@/lib/mwa'

const CHAIN = 'solana:mainnet'
const IDENTITY = { name: 'Narrative Baskets', uri: 'https://github.com/ayrus-creator/narrative-baskets' }
const OLD_IDENTITY = { name: 'Narrative Baskets', uri: 'https://narrative-baskets.onrender.com', icon: 'icon.png' }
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
  reauthorizeFails?: boolean
  account?: Uint8Array
  caps?: MwaCapabilities
  signAndSend?: (payloads: string[]) => Promise<{ signatures: string[] }>
}

/** A scripted wallet; `calls` records every request in order. */
function fakeWallet(o: FakeOptions = {}) {
  const calls: { method: string; params?: unknown }[] = []
  let sessions = 0
  const result = (token: string): MwaAuthorizationResult => ({
    accounts: [{ address: fromUint8Array(o.account ?? KEY_A), label: 'Phantom' }],
    auth_token: token,
    wallet_uri_base: 'https://phantom.app/ul/v1',
  })
  const wallet: MwaWallet = {
    async authorize(params) {
      calls.push({ method: params.auth_token ? 'reauthorize' : 'authorize', params })
      if (params.auth_token && o.reauthorizeFails) throw protocolError(-1, 'auth token not valid')
      return result(params.auth_token ? 'token-2' : 'token-1')
    },
    async getCapabilities() {
      calls.push({ method: 'getCapabilities' })
      return o.caps ?? { max_transactions_per_request: 10, supports_sign_and_send_transactions: true }
    },
    async signAndSendTransactions({ payloads }) {
      calls.push({ method: 'signAndSendTransactions', params: payloads.length })
      if (o.signAndSend) return o.signAndSend(payloads)
      return { signatures: payloads.map((p) => fromUint8Array(new Uint8Array(64).fill(toUint8Array(p)[0]! + 100))) }
    },
    async signTransactions({ payloads }) {
      calls.push({ method: 'signTransactions', params: payloads.length })
      return { signed_payloads: payloads.map((p, i) => fromUint8Array(sign(toUint8Array(p), 50 + i))) }
    },
  }
  return {
    calls,
    sessions: () => sessions,
    transact: async <T>(cb: (w: MwaWallet) => Promise<T>) => {
      sessions++
      return cb(wallet)
    },
  }
}

function setup(o: FakeOptions = {}, sendRaw?: (b64: string) => Promise<string>) {
  const w = fakeWallet(o)
  const store = new MemoryStore()
  const logs: string[] = []
  const sent: string[] = []
  const mwa = createMwa({
    transact: w.transact,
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
  })
  return { ...w, store, logs, sent, mwa }
}

describe('MWA connect', () => {
  it('authorizes fresh on mainnet with the identity, and stores the account and token', async () => {
    const t = setup()
    const w = await t.mwa.connect()
    expect(w).toMatchObject({ address: ADDR_A, authToken: 'token-1', chain: CHAIN, label: 'Phantom' })
    expect(t.calls).toEqual([{ method: 'authorize', params: { chain: CHAIN, identity: IDENTITY } }])
    expect(JSON.parse(t.store.data.get(STORE_KEY)!)).toMatchObject({ address: ADDR_A, authToken: 'token-1' })
    expect(await t.mwa.load()).toMatchObject({ address: ADDR_A })
    expect(t.logs.some((l) => l.includes('authorize OK'))).toBe(true)
  })

  it('reauthorizes with the stored token next time', async () => {
    const t = setup()
    await t.mwa.connect()
    await t.mwa.connect()
    expect(t.calls[1]).toEqual({
      method: 'reauthorize',
      params: { chain: CHAIN, identity: IDENTITY, auth_token: 'token-1' },
    })
    expect((await t.mwa.load())!.authToken).toBe('token-2')
  })

  it('falls back to a fresh authorize in the same session when reauthorize fails, and logs the error', async () => {
    const t = setup({ reauthorizeFails: true })
    await t.store.setItem(
      STORE_KEY,
      JSON.stringify({ address: ADDR_A, label: 'x', authToken: 'stale', chain: CHAIN, identity: IDENTITY }),
    )
    await t.mwa.connect()
    expect(t.sessions()).toBe(1)
    expect(t.calls.map((c) => c.method)).toEqual(['reauthorize', 'authorize'])
    expect(
      t.logs.some((l) => l.includes('reauthorize FAILED: ERROR_AUTHORIZATION_FAILED (-1): auth token not valid')),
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
    expect(t.calls).toEqual([{ method: 'authorize', params: { chain: CHAIN, identity: IDENTITY } }])
    expect(JSON.parse(t.store.data.get(STORE_KEY)!).identity).toEqual(IDENTITY)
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
    expect(t.calls[0]).toEqual({ method: 'authorize', params: { chain: CHAIN, identity: IDENTITY } })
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
    expect(t.calls.slice(1).map((c) => c.method)).toEqual(['reauthorize', 'getCapabilities', 'signAndSendTransactions'])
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
    expect(t.calls.map((c) => c.method)).toEqual(['authorize', 'getCapabilities', 'signAndSendTransactions'])
  })

  it("batches to the wallet's max_transactions_per_request inside the same session", async () => {
    const t = setup({ caps: { max_transactions_per_request: 2, supports_sign_and_send_transactions: true } })
    const { outcomes } = await t.mwa.signAndSend(txs())
    expect(t.sessions()).toBe(1)
    expect(t.calls.filter((c) => c.method === 'signAndSendTransactions').map((c) => c.params)).toEqual([2, 1])
    expect(outcomes.every((o) => o.signature)).toBe(true)
  })

  it('falls back to signTransactions + RPC when signAndSendTransactions fails for several', async () => {
    const t = setup({ signAndSend: async () => Promise.reject(protocolError(-4, 'not submitted')) })
    const wires = txs()
    const { outcomes } = await t.mwa.signAndSend(wires)
    expect(t.sessions()).toBe(1)
    expect(t.calls.map((c) => c.method)).toEqual([
      'authorize',
      'getCapabilities',
      'signAndSendTransactions',
      'signTransactions',
    ])
    expect(t.sent).toHaveLength(3)
    expect(outcomes.map((o) => o.signature)).toEqual([0, 1, 2].map((i) => b58(new Uint8Array(64).fill(50 + i))))
    expect(t.logs.some((l) => l.includes('signAndSendTransactions FAILED: ERROR_NOT_SUBMITTED (-4)'))).toBe(true)
  })

  it('uses signTransactions + RPC straight away when the wallet says it cannot sign-and-send', async () => {
    const t = setup({ caps: { max_transactions_per_request: 10, supports_sign_and_send_transactions: false } })
    await t.mwa.signAndSend(txs())
    expect(t.calls.map((c) => c.method)).not.toContain('signAndSendTransactions')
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
    const t = setup({ caps: { supports_sign_and_send_transactions: false } }, async (b64) => {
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
    expect(t.calls.map((c) => c.method)).not.toContain('signTransactions')
  })

  it('does not fall back when the wallet session closed', async () => {
    const t = setup({ signAndSend: async () => Promise.reject(sessionError('ERROR_SESSION_CLOSED', 'closed')) })
    await expect(t.mwa.signAndSend(txs())).rejects.toThrow('closed')
    expect(t.calls.map((c) => c.method)).not.toContain('signTransactions')
  })

  it('refuses when the wallet authorizes a different account than the swaps were built for', async () => {
    const t = setup({ account: KEY_B })
    await expect(t.mwa.signAndSend(txs(), ADDR_A)).rejects.toThrow(/built for/)
    expect(t.calls.map((c) => c.method)).toEqual(['authorize'])
  })
})

describe('MWA helpers', () => {
  it('compares identities by name, uri and icon', () => {
    expect(sameIdentity(IDENTITY, { ...IDENTITY })).toBe(true)
    expect(sameIdentity(OLD_IDENTITY, IDENTITY)).toBe(false)
    expect(sameIdentity({ ...IDENTITY, icon: 'a.png' }, IDENTITY)).toBe(false)
    expect(sameIdentity(undefined, IDENTITY)).toBe(false)
  })

  it('the app identity is the GitHub repo, without an icon; the API stays on Render', () => {
    expect(AppConfig.identity).toEqual({
      name: 'Narrative Baskets',
      uri: 'https://github.com/ayrus-creator/narrative-baskets',
    })
    expect(AppConfig.apiUrl).toBe(
      process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || 'https://narrative-baskets.onrender.com',
    )
  })

  it('reads the fee payer signature from a signed wire transaction', () => {
    expect(firstSignature(sign(tx(), 3))).toBe(b58(new Uint8Array(64).fill(3)))
  })

  it('describes wallet errors with their code', () => {
    expect(describeMwaError(protocolError(-1, 'declined'))).toMatch(/didn't authorize the app \(declined\)/)
    expect(describeMwaError(sessionError('ERROR_WALLET_NOT_FOUND', 'x'))).toMatch(/No Solana wallet/)
    expect(describeMwaError(protocolError(-32601, 'nope'))).toBe('nope [METHOD_NOT_FOUND (-32601)]')
  })
})
