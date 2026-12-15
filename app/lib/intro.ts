import type { KeyValueStore } from '@/lib/mwa'

/**
 * The cold-start intro, as a timeline (ms): "ORBIT" holds still, its letters turn into coins one after another,
 * the coins pull apart onto the ring and the ring turns, then it moves into its background spot as Home fades in.
 * The first launch ever plays the full ~11 s version; later launches a ~3 s one.
 */
export interface IntroTimeline {
  /** The word holds still (the splash's word; it grows to its intro size early in this). */
  holdMs: number
  /** The letters turn into coins, one after another. */
  flipMs: number
  /** The coins pulling apart onto the ring (starts as the flip ends; part of `ringMs`). */
  gatherMs: number
  /** The ring turning, from the end of the flip to the hand-off. */
  ringMs: number
  /** The ring settles into its background spot while Home fades in. */
  handoffMs: number
}

export const FULL_INTRO: IntroTimeline = {
  holdMs: 4_000,
  flipMs: 3_000,
  gatherMs: 1_400,
  ringMs: 4_000,
  handoffMs: 900,
}
export const SHORT_INTRO: IntroTimeline = { holdMs: 800, flipMs: 1_000, gatherMs: 700, ringMs: 700, handoffMs: 700 }

export const flipAt = (t: IntroTimeline) => t.holdMs
export const gatherAt = (t: IntroTimeline) => t.holdMs + t.flipMs
/** When the hand-off starts (if the data is ready). */
export const handoffAt = (t: IntroTimeline) => t.holdMs + t.flipMs + t.ringMs
/** The whole intro, hand-off included. */
export const introTotalMs = (t: IntroTimeline) => handoffAt(t) + t.handoffMs

/** If the themes aren't in when the timeline ends, the ring keeps turning up to this long more. */
export const INTRO_WAIT_MS = 2_000
/** Taps skip the intro only after this long (a stray tap on launch shouldn't). */
export const INTRO_SKIP_AFTER_MS = 1_000

/** When the hand-off starts, from launch: the timeline's end, or later if the data is late (at most WAIT more). */
export function introEndMs(readyAtMs: number | null, t: IntroTimeline = SHORT_INTRO): number {
  const end = handoffAt(t)
  return Math.min(end + INTRO_WAIT_MS, Math.max(end, readyAtMs ?? end + INTRO_WAIT_MS))
}

export const canSkipIntro = (elapsedMs: number) => elapsedMs >= INTRO_SKIP_AFTER_MS

/** The short intro's flip start (the splash hand-off checks the word has grown by then). */
export const INTRO_FLIP_AT = SHORT_INTRO.holdMs
/** If anything holds the intro up, the app shows anyway this long after launch (covers the full intro). */
export const INTRO_FAILSAFE_MS = introTotalMs(FULL_INTRO) + INTRO_WAIT_MS + 3_000

/** Set once the full intro has played on this phone: later launches get the short one. */
export const INTRO_SEEN_KEY = 'narrative-baskets:intro-seen:v1'

/** Which intro this launch plays: the full one until it has been seen once (short if storage can't be read). */
export async function introTimeline(store: KeyValueStore): Promise<IntroTimeline> {
  try {
    return (await store.getItem(INTRO_SEEN_KEY)) ? SHORT_INTRO : FULL_INTRO
  } catch {
    return SHORT_INTRO
  }
}

export const markIntroSeen = (store: KeyValueStore) =>
  Promise.resolve(store.setItem(INTRO_SEEN_KEY, new Date().toISOString())).catch(() => undefined)

/**
 * Letter `j`'s turn into a coin (0..1, eased) at flip progress `f` (linear in time): each letter takes 40% of the
 * flip and starts 15% after the one before, so they turn one after another and the last ends with the flip.
 */
export const letterFlip = (f: number, j: number) => {
  'worklet'
  const x = Math.min(1, Math.max(0, (f - j * 0.15) / 0.4))
  return x * x * (3 - 2 * x)
}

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
