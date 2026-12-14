/**
 * Replace the recent blockhash of an UNSIGNED wire transaction (legacy or v0). Mainnet runs ~213 ms
 * slots, so a blockhash is valid for only ~31 s (150 blocks); the app writes a fresh one into the swaps
 * inside the wallet session, right before the signing request, so the wallet gets all of it.
 *
 * Wire layout: compact-u16 signature count, 64 bytes per signature, then the message:
 * [0x80 | version] (v0 only), 3 header bytes, compact-u16 account count, 32 bytes per account, then the
 * 32-byte recent blockhash.
 */
import { getBase58Encoder } from '@solana/kit'

function compactU16(bytes: Uint8Array, at: number): { value: number; size: number } {
  let value = 0
  for (let size = 0; size < 3; size++) {
    const b = bytes[at + size]
    if (b === undefined) throw new Error('truncated transaction')
    value |= (b & 0x7f) << (7 * size)
    if ((b & 0x80) === 0) return { value, size: size + 1 }
  }
  throw new Error('bad compact-u16')
}

/** Byte offset of the recent blockhash in a wire transaction. */
export function blockhashOffset(wire: Uint8Array): number {
  const sigs = compactU16(wire, 0)
  let at = sigs.size + 64 * sigs.value
  if (wire[at]! & 0x80) at += 1 // versioned message prefix
  at += 3 // header
  const keys = compactU16(wire, at)
  at += keys.size + 32 * keys.value
  if (at + 32 > wire.length) throw new Error('truncated transaction')
  return at
}

/** True when every signature slot is still empty (all zero). */
export function isUnsigned(wire: Uint8Array): boolean {
  const sigs = compactU16(wire, 0)
  return wire.subarray(sigs.size, sigs.size + 64 * sigs.value).every((b) => b === 0)
}

/** A copy of `wire` with `blockhash` (base58) as its recent blockhash. Refuses signed transactions. */
export function withBlockhash(wire: Uint8Array, blockhash: string): Uint8Array {
  if (!isUnsigned(wire)) throw new Error('refusing to change the blockhash of a signed transaction')
  const hash = new Uint8Array(getBase58Encoder().encode(blockhash))
  if (hash.length !== 32) throw new Error('a blockhash is 32 bytes')
  const out = wire.slice()
  out.set(hash, blockhashOffset(wire))
  return out
}

/** Signer public keys (the first numRequiredSignatures account keys) and where the message starts. */
function signerLayout(wire: Uint8Array): {
  count: number
  countSize: number
  messageAt: number
  signers: Uint8Array[]
} {
  const sigs = compactU16(wire, 0)
  const messageAt = sigs.size + 64 * sigs.value
  let at = messageAt
  if (wire[at]! & 0x80) at += 1
  const required = wire[at]!
  at += 3
  const keys = compactU16(wire, at)
  at += keys.size
  const signers: Uint8Array[] = []
  for (let i = 0; i < Math.min(required, keys.value); i++) signers.push(wire.subarray(at + 32 * i, at + 32 * (i + 1)))
  return { count: sigs.value, countSize: sigs.size, messageAt, signers }
}

/** The signer keys and the signature count's size of a wire transaction. */
export function signerKeys(wire: Uint8Array): { countSize: number; signers: Uint8Array[] } {
  const { countSize, signers } = signerLayout(wire)
  return { countSize, signers }
}

/** The message bytes (what every signer signs) of a wire transaction. */
export const messageOf = (wire: Uint8Array) => wire.subarray(signerLayout(wire).messageAt)

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * The wallet's signature put into `original` (which may already carry another signer's signature, e.g. the
 * devnet demo's treasury). Some wallets return a transaction holding only their own signature (the stock
 * Mock MWA Wallet rebuilds it as [itsSignature] + message), which the network would reject. If the wallet
 * changed the message, its version is returned as is.
 */
export function mergeSignatures(original: Uint8Array, signed: Uint8Array, signer: string): Uint8Array {
  const o = signerLayout(original)
  const s = signerLayout(signed)
  if (!sameBytes(original.subarray(o.messageAt), signed.subarray(s.messageAt))) return signed
  const key = new Uint8Array(getBase58Encoder().encode(signer))
  const slot = o.signers.findIndex((k) => sameBytes(k, key))
  if (slot < 0) return signed
  // The wallet's signature: its slot when the layout is complete, else the only one it returned.
  const from = s.count === o.signers.length ? slot : 0
  const sig = signed.subarray(s.countSize + 64 * from, s.countSize + 64 * (from + 1))
  if (sig.every((b) => b === 0)) return signed
  const out = original.slice()
  out.set(sig, o.countSize + 64 * slot)
  return out
}
