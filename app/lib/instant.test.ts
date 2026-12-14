import { ed25519 } from '@noble/curves/ed25519.js'
import { getBase58Encoder } from '@solana/kit'
import { describe, expect, it } from 'vitest'
import { messageOf } from '@/lib/blockhash'
import { instantAllowed, keyFromSeed, newInstantKey, seedFromText, seedToText, signWith } from '@/lib/instant'

/** A legacy wire transaction with two signers (treasury first, as the demo builds it) and no instructions. */
function twoSignerTx(treasury: Uint8Array, user: Uint8Array, treasurySig: Uint8Array) {
  const program = new Uint8Array(32).fill(7)
  const message = new Uint8Array([2, 0, 1, 3, ...treasury, ...user, ...program, ...new Uint8Array(32).fill(9), 0])
  return new Uint8Array([2, ...treasurySig, ...new Uint8Array(64), ...message])
}

describe('instant demo account', () => {
  it('is only allowed on devnet', () => {
    expect(instantAllowed('solana:devnet')).toBe(true)
    expect(instantAllowed('solana:mainnet')).toBe(false)
    expect(instantAllowed('solana:testnet')).toBe(false)
  })

  it('stores its seed as text and gets the same address back', () => {
    const k = newInstantKey()
    expect(keyFromSeed(seedFromText(seedToText(k.seed))).address).toBe(k.address)
  })

  it("signs its own slot and keeps the treasury's signature", () => {
    const k = newInstantKey()
    const treasury = new Uint8Array(32).fill(1)
    const treasurySig = new Uint8Array(64).fill(5)
    const wire = twoSignerTx(treasury, new Uint8Array(getBase58Encoder().encode(k.address)), treasurySig)
    const signed = signWith(wire, k)
    expect([...signed.subarray(1, 65)]).toEqual([...treasurySig])
    const sig = signed.subarray(65, 129)
    expect(ed25519.verify(sig, messageOf(wire), getBase58Encoder().encode(k.address) as Uint8Array)).toBe(true)
    expect([...messageOf(signed)]).toEqual([...messageOf(wire)])
  })

  it('refuses a transaction it is not a signer of', () => {
    const k = newInstantKey()
    const wire = twoSignerTx(new Uint8Array(32).fill(1), new Uint8Array(32).fill(2), new Uint8Array(64))
    expect(() => signWith(wire, k)).toThrow(/not for this account/)
  })
})
