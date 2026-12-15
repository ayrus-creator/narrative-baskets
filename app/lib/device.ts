import { PixelRatio, Platform } from 'react-native'

let forced: boolean | null = null

/** Test override for isLowEnd(). */
export function setLowEndOverride(on: boolean | null) {
  forced = on
}

/**
 * Low-end Android (the Galaxy J7 class): Android 10 or older, or an xhdpi (2x) screen or less. These get the
 * lighter space layer: ~40 stars, 7 ring coins, no shine sweeps and no glass blur.
 */
export function isLowEnd(): boolean {
  if (forced != null) return forced
  if (Platform.OS !== 'android') return false
  return Number(Platform.Version) <= 29 || PixelRatio.get() <= 2
}
