/**
 * Wallet smoke test: ONE trivial transaction (a Memo, legacy message, no lookup tables) through the exact
 * signing path the swaps use (lib/mwa.ts signAndSend). If the wallet can't sign this from our app either,
 * the problem is the wallet session or the app's identity, not the swaps.
 */
import {
  address,
  appendTransactionMessageInstruction,
  Blockhash,
  compileTransaction,
  createTransactionMessage,
  getTransactionEncoder,
  getUtf8Encoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'

export const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
export const SMOKE_TEST_MEMO = 'narrative-baskets test'

/** An unsigned legacy transaction: fee payer `payer`, one Memo instruction, no other accounts. */
export function memoTransaction(
  payer: string,
  blockhash: string,
  lastValidBlockHeight: number,
  memo = SMOKE_TEST_MEMO,
): Uint8Array {
  const message = pipe(
    createTransactionMessage({ version: 'legacy' }),
    (m) => setTransactionMessageFeePayer(address(payer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: blockhash as Blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) },
        m,
      ),
    (m) =>
      appendTransactionMessageInstruction(
        { programAddress: address(MEMO_PROGRAM), data: new Uint8Array(getUtf8Encoder().encode(memo)) },
        m,
      ),
  )
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)))
}

/** The [MWA] log lines, for a screen to show while it runs a test. */
type Listener = (line: string) => void
const listeners = new Set<Listener>()

/** Print to Metro with the [MWA] prefix and pass the line to any listener. */
export function mwaLog(...args: unknown[]) {
  console.log('[MWA]', ...args)
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
  for (const l of listeners) l(line)
}

export function onMwaLog(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
