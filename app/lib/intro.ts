import { makeMutable } from 'react-native-reanimated'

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

/**
 * Shared by the intro and the space background (different trees): 0 while the intro plays, 1 once the app is
 * shown. `ringPose` moves the background ring from the centre to its spot; `appFade` fades the app in.
 */
export const introRingPose = makeMutable(1)
export const introAppFade = makeMutable(1)

let played = false
/** True once per process: a cold start. Resuming from the background keeps the JS alive, so no replay. */
export function claimIntro(): boolean {
  if (played) return false
  played = true
  introRingPose.set(0)
  introAppFade.set(0)
  return true
}
