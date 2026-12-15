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

/**
 * The word's look, shared by the intro (components/space-background) and the splash image
 * (scripts/make-brand-art.mjs), so the splash and the intro's first frame are the same picture.
 * Sizes are fractions of the letter size L (dp): letter centres are LETTER_PITCH·L apart, the baseline sits
 * LETTER_BASELINE·L below the screen's centre, and the glow is a blur of LETTER_GLOW·L.
 */
export const LETTER_PITCH = 1.12
export const LETTER_BASELINE = 0.36
export const LETTER_GLOW = 0.14
export const LETTER_GLOW_ALPHA = 0.55
export const LETTER_COLOR = '#F5F0F0'
export const LETTER_GLOW_COLOR = '#FF5A78'
/**
 * The letter size on the splash (dp). Android 12+ shows the splash icon inside a 192 dp circle, so the word
 * (glow included) has to fit in it; the intro opens at this size, then grows the word to its own.
 */
export const SPLASH_LETTER_DP = 30
/** The splash icon's canvas (dp; expo-splash-screen centres the image on it) and the PNG's scale. */
export const SPLASH_CANVAS_DP = 288
export const SPLASH_PX_PER_DP = 4
/** The splash fades out over this long (Android); the word grows only once it has gone, so nothing ghosts. */
export const SPLASH_FADE_MS = 400
export const INTRO_GROW_AT = SPLASH_FADE_MS
export const INTRO_GROW_MS = 380

/** The word's letter size at intro progress `grow` (0: the splash's size, 1: the intro's `full` size). */
export const letterSizeAt = (grow: number, full: number) => {
  'worklet'
  const g = Math.min(1, Math.max(0, grow))
  return SPLASH_LETTER_DP + (full - SPLASH_LETTER_DP) * g * g * (3 - 2 * g)
}
