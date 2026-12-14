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
import { blockhashOffset, isUnsigned, mergeSignatures, withBlockhash } from '@/lib/blockhash'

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

describe('mergeSignatures', () => {
  const USER = b58(new Uint8Array(32).fill(2))
  const PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
  /** Fee payer (slot 0) + the user as a second signer (slot 1), both slots empty. */
  function twoSigner(): Uint8Array {
    const m = pipe(
      createTransactionMessage({ version: 'legacy' }),
      (x) => setTransactionMessageFeePayer(address(PAYER), x),
      (x) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: OLD as Blockhash, lastValidBlockHeight: 1n }, x),
      (x) =>
        appendTransactionMessageInstruction(
          {
            programAddress: address(PROGRAM),
            accounts: [{ address: address(USER), role: 2 }],
            data: new Uint8Array([1]),
          },
          x,
        ),
    )
    return new Uint8Array(getTransactionEncoder().encode(compileTransaction(m)))
  }
  const sigA = new Uint8Array(64).fill(0xaa)
  const sigU = new Uint8Array(64).fill(0x55)
  const message = (w: Uint8Array) => w.subarray(1 + 64 * w[0]!)

  it('keeps the co-signer and adds the wallet signature from a complete transaction', () => {
    const original = twoSigner()
    expect(original[0]).toBe(2)
    original.set(sigA, 1) // the server co-signed slot 0
    const fromWallet = original.slice()
    fromWallet.set(new Uint8Array(64), 1) // the wallet dropped slot 0...
    fromWallet.set(sigU, 65) // ...and signed slot 1
    const merged = mergeSignatures(original, fromWallet, USER)
    expect([...merged.subarray(1, 65)]).toEqual([...sigA])
    expect([...merged.subarray(65, 129)]).toEqual([...sigU])
  })

  it('rebuilds from a wallet that returned only its own signature (stock Mock MWA Wallet)', () => {
    const original = twoSigner()
    original.set(sigA, 1)
    const fromWallet = new Uint8Array([1, ...sigU, ...message(original)])
    const merged = mergeSignatures(original, fromWallet, USER)
    expect(merged.length).toBe(original.length)
    expect([...merged.subarray(1, 65)]).toEqual([...sigA])
    expect([...merged.subarray(65, 129)]).toEqual([...sigU])
  })

  it("returns the wallet's transaction when the wallet changed the message", () => {
    const original = twoSigner()
    const fromWallet = original.slice()
    fromWallet[fromWallet.length - 1] = 7
    expect(mergeSignatures(original, fromWallet, USER)).toBe(fromWallet)
  })
})
