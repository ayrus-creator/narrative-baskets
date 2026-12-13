import {
  address,
  appendTransactionMessageInstruction,
  Blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  TransactionVersion,
} from '@solana/kit'
import { describe, expect, it } from 'vitest'
import { blockhashOffset, isUnsigned, withBlockhash } from '@/lib/blockhash'

const b58 = (b: Uint8Array) => getBase58Decoder().decode(b)
const PAYER = b58(new Uint8Array(32).fill(1))
const OLD = b58(new Uint8Array(32).fill(9))
const FRESH = b58(new Uint8Array(32).fill(7))

function tx(version: TransactionVersion): Uint8Array {
  const m = pipe(
    createTransactionMessage({ version }),
    (x) => setTransactionMessageFeePayer(address(PAYER), x),
    (x) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: OLD as Blockhash, lastValidBlockHeight: 1n }, x),
    (x) =>
      appendTransactionMessageInstruction(
        {
          programAddress: address('ComputeBudget111111111111111111111111111111'),
          data: new Uint8Array([2, 1, 2, 3, 4]),
        },
        x,
      ),
  )
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(m)))
}

/** The blockhash as @solana/kit decodes it from the message bytes (independent of lib/blockhash.ts). */
const decodedBlockhash = (wire: Uint8Array) =>
  getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(wire).messageBytes).lifetimeToken

describe('withBlockhash', () => {
  it.each([0, 'legacy'] as const)('replaces the recent blockhash of a %s transaction, nothing else', (v) => {
    const wire = tx(v)
    expect(decodedBlockhash(wire)).toBe(OLD)
    const out = withBlockhash(wire, FRESH)
    expect(decodedBlockhash(out)).toBe(FRESH)
    expect(out.length).toBe(wire.length)
    const at = blockhashOffset(wire)
    // Only those 32 bytes differ.
    const diff = [...out].map((b, i) => (b !== wire[i] ? i : -1)).filter((i) => i >= 0)
    expect(diff.every((i) => i >= at && i < at + 32)).toBe(true)
    expect(wire.subarray(at, at + 32)).toEqual(new Uint8Array(32).fill(9))
  })

  it('refuses a signed transaction (its signature would no longer match)', () => {
    const wire = tx(0)
    expect(isUnsigned(wire)).toBe(true)
    const signedWire = wire.slice()
    signedWire.fill(5, 1, 65)
    expect(isUnsigned(signedWire)).toBe(false)
    expect(() => withBlockhash(signedWire, FRESH)).toThrow(/signed/)
  })

  it('refuses a value that is not a 32-byte blockhash', () => {
    expect(() => withBlockhash(tx(0), '1111')).toThrow(/32 bytes/)
  })
})
