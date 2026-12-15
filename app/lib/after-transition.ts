import { useEffect, useState } from 'react'

/** Heavy parts mount this long after a screen opens: just after its native slide (260 ms) has finished. */
export const AFTER_TRANSITION_MS = 320

/**
 * False while a screen is sliding in, true once it has settled: mount heavy parts (Skia systems, charts) only then,
 * so nothing heavy competes with the native transition.
 */
export function useAfterTransition(delayMs = AFTER_TRANSITION_MS): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setReady(true), delayMs)
    return () => clearTimeout(id)
  }, [delayMs])
  return ready
}
