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
import { describe, expect, it } from 'vitest'
import { ChainLookup, findSent } from '@/lib/find-sent'

const b58 = (b: Uint8Array) => getBase58Decoder().decode(b)
const OWNER = b58(new Uint8Array(32).fill(1))

/** An unsigned transaction; `n` makes its message unique (different blockhash). */
function tx(n: number): Uint8Array {
  const m = pipe(
    createTransactionMessage({ version: 0 }),
    (x) => setTransactionMessageFeePayer(address(OWNER), x),
    (x) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: b58(new Uint8Array(32).fill(n)) as Blockhash, lastValidBlockHeight: 1n },
        x,
      ),
  )
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(m)))
}
const signed = (wire: Uint8Array) => {
  const out = wire.slice()
  out.fill(5, 1, 65)
  return out
}

function chain(onChain: Record<string, Uint8Array | null>) {
  const loads: string[] = []
  const c: ChainLookup = {
    recentSignatures: async () => Object.keys(onChain),
    transactionWire: async (sig) => {
      loads.push(sig)
      return onChain[sig] ?? null
    },
    blockHeight: async () => 0,
  }
  return { c, loads }
}

describe('findSent', () => {
  it("matches our transactions to the owner's recent ones by message, whatever the signature", async () => {
    const { c } = chain({ other: signed(tx(9)), s2: signed(tx(2)), s1: signed(tx(1)) })
    expect(await findSent(c, OWNER, [tx(1), tx(2), tx(3)])).toEqual(['s1', 's2', undefined])
  })

  it('loads each transaction once across polls, and retries ones the node did not have yet', async () => {
    const onChain: Record<string, Uint8Array | null> = { s1: null }
    const { c, loads } = chain(onChain)
    const cache = new Map<string, Uint8Array | null>()
    expect(await findSent(c, OWNER, [tx(1)], cache)).toEqual([undefined])
    onChain.s1 = signed(tx(1))
    onChain.other = signed(tx(8))
    expect(await findSent(c, OWNER, [tx(1)], cache)).toEqual(['s1'])
    expect(await findSent(c, OWNER, [tx(8), tx(1)], cache)).toEqual(['other', 's1'])
    expect(loads).toEqual(['s1', 's1', 'other'])
  })
})
