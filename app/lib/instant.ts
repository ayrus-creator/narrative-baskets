import { ed25519 } from '@noble/curves/ed25519.js'
import { getBase58Decoder, getBase58Encoder } from '@solana/kit'
import { messageOf, signerKeys } from '@/lib/blockhash'

/**
 * "Try instantly" (Demo mode only): a devnet keypair kept in the phone's secure storage, for people without a
 * Mobile Wallet Adapter wallet. Transactions are approved in the app's own sheet and signed here.
 */

/** Only these chains may ever use an in-app key: never mainnet. */
export const INSTANT_CHAINS = new Set(['solana:devnet'])
export const instantAllowed = (chain: string) => INSTANT_CHAINS.has(chain)

export const instantKeyName = (chain: string) => `narrative-baskets.instant-key.v1.${chain.replace(/[^a-z0-9]/gi, '_')}`

export interface InstantKey {
  /** 32-byte Ed25519 seed. */
  seed: Uint8Array
  address: string
}

export function keyFromSeed(seed: Uint8Array): InstantKey {
  if (seed.length !== 32) throw new Error('an Ed25519 seed is 32 bytes')
  return { seed, address: getBase58Decoder().decode(ed25519.getPublicKey(seed)) }
}

export const newInstantKey = (): InstantKey => keyFromSeed(ed25519.utils.randomSecretKey())

export const seedToText = (seed: Uint8Array) => getBase58Decoder().decode(seed)
export const seedFromText = (text: string) => new Uint8Array(getBase58Encoder().encode(text))

/**
 * `wire` with this key's signature written into its signer slot; other signatures (the demo treasury's)
 * stay as they are. Refuses a transaction this key isn't a signer of.
 */
export function signWith(wire: Uint8Array, key: InstantKey): Uint8Array {
  const { countSize, signers } = signerKeys(wire)
  const pub = getBase58Encoder().encode(key.address)
  const slot = signers.findIndex((k) => k.length === pub.length && k.every((b, i) => b === pub[i]))
  if (slot < 0) throw new Error('this transaction is not for this account')
  const sig = ed25519.sign(messageOf(wire), key.seed)
  const out = wire.slice()
  out.set(sig, countSize + 64 * slot)
  return out
}

/** What the approval sheet shows: the screen that asks for a signature says what it pays and gets. */
export interface ApprovalSummary {
  title: string
  pay: string
  get: string[]
  note?: string
}
