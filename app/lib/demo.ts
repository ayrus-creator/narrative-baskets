import { ApiError } from '@/lib/api'
import { describeMwaError } from '@/lib/mwa'

/** What to show when a demo buy fails; `needsUsdc` offers the faucet. */
export function demoBuyError(e: unknown): { text: string; needsUsdc?: boolean } {
  if (e instanceof ApiError) {
    const code = e.body?.code
    if (code === 'insufficient_balance') return { text: e.message, needsUsdc: true }
    if (code === 'demo_disabled') return { text: 'Demo mode is not switched on on the server yet.' }
    if (code === 'treasury_empty') return { text: 'The demo treasury is out of devnet SOL. Try again later.' }
    return { text: e.message }
  }
  return { text: describeMwaError(e) }
}
