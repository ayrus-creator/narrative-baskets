/**
 * After the wallet timed out, find which of our transactions it sent anyway: a transaction's message
 * (everything but the signatures) is exactly what we built, so compare it with the wallet's recent
 * transactions. Once the block height passes the transactions' lastValidBlockHeight, anything not found
 * can never land.
 */
import { getTransactionDecoder } from '@solana/kit'

export interface ChainLookup {
  /** The owner's most recent transaction signatures, newest first. */
  recentSignatures(owner: string): Promise<string[]>
  /** A transaction's wire bytes, or null if the node doesn't have it (yet). */
  transactionWire(signature: string): Promise<Uint8Array | null>
  blockHeight(): Promise<number>
}

const decoder = getTransactionDecoder()

/** The message bytes of a wire transaction (signed or not). */
export const messageBytes = (wire: Uint8Array): Uint8Array => new Uint8Array(decoder.decode(wire).messageBytes)

const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * For each unsigned transaction, the signature it landed with, if found. `cache` (signature -> message,
 * null when not loadable yet) avoids loading the same transaction twice across polls.
 */
export async function findSent(
  chain: ChainLookup,
  owner: string,
  unsigned: Uint8Array[],
  cache: Map<string, Uint8Array | null> = new Map(),
): Promise<(string | undefined)[]> {
  const wanted = unsigned.map(messageBytes)
  const found: (string | undefined)[] = wanted.map(() => undefined)
  for (const sig of await chain.recentSignatures(owner)) {
    if (found.every(Boolean)) break
    let msg = cache.get(sig)
    if (!msg) {
      const wire = await chain.transactionWire(sig)
      msg = wire ? messageBytes(wire) : null
      cache.set(sig, msg)
    }
    if (!msg) continue
    const i = wanted.findIndex((w, k) => !found[k] && equal(w, msg!))
    if (i >= 0) found[i] = sig
  }
  return found
}
