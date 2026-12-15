/** The cold-start intro: the coin ring alone, centred, with "Orbit" fading in, while themes load. */
export const INTRO_MIN_MS = 3_000
export const INTRO_MAX_MS = 5_000
/** Taps skip the intro only after this long (a stray tap on launch shouldn't). */
export const INTRO_SKIP_AFTER_MS = 1_000
/** The hand-off: the ring settles into its background spot while Home fades in. */
export const INTRO_HANDOFF_MS = 900

/** When the intro ends, from launch: when the data is ready, but never before 3 s nor after 5 s. */
export function introEndMs(readyAtMs: number | null): number {
  return Math.min(INTRO_MAX_MS, Math.max(INTRO_MIN_MS, readyAtMs ?? INTRO_MAX_MS))
}

export const canSkipIntro = (elapsedMs: number) => elapsedMs >= INTRO_SKIP_AFTER_MS

/** The letters' flip into coins, and the coins pulling apart into the ring (ms from launch). */
export const INTRO_LETTERS_MS = 600
export const INTRO_FLIP_AT = 800
export const INTRO_FLIP_MS = 1_000
export const INTRO_GATHER_AT = 1_900
export const INTRO_GATHER_MS = 1_000
/** If anything holds the intro up, the app shows anyway this long after launch. */
export const INTRO_FAILSAFE_MS = INTRO_MAX_MS + 3_000

export const INTRO_WORD = 'ORBIT'

/** Which ring coin each letter becomes: spread evenly round a ring of `n` coins. */
export const letterRingIndex = (j: number, n: number) => Math.round((j * n) / INTRO_WORD.length) % n

let played = false
/** True once per process: a cold start. Resuming from the background keeps the JS alive, so no replay. */
export function claimIntro(): boolean {
  if (played) return false
  played = true
  return true
}

/** Tests. */
export function resetIntro() {
  played = false
}
