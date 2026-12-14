import { plainError, type PlainError } from '@/lib/errors'

/** What to show when a demo buy or cash out fails; `needsUsdc` offers the faucet. */
export const demoBuyError = (e: unknown): PlainError => plainError(e)
