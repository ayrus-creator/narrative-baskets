import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import type { HeatLabel } from '@/lib/api'

/**
 * One heat scale (0-100, from the server) drives every theme body, continuously: no hard jumps.
 *   85-100 giant star: largest, big bright corona, flares, lens glow, fastest orbits
 *   55-85  sun: glowing, steady corona
 *   30-55  cooling star: shrinking, dimmer, glow shifting to orange-red, corona fading
 *   0-30   cold planet: small, dim, rocky and icy blue-grey, faint frost rim, no glow, slowest orbits
 * Every curve is a piecewise-linear interpolation over these stops; all are worklet-safe (they run on the UI
 * thread while a body morphs).
 */
export const BANDS = { giant: 85, hot: 55, warm: 30 } as const

/** A temperature for themes from an older server (label only): the middle of each label's band. */
export function temperatureOf(temperature: number | null | undefined, label?: HeatLabel): number {
  if (temperature != null && Number.isFinite(temperature)) return Math.max(0, Math.min(100, temperature))
  return label === 'HOT' ? 70 : label === 'COOLING' ? 15 : 45
}

const T = [0, 25, 30, 35, 55, 70, 85, 100]
/** Piecewise-linear through the stops T, clamped at both ends. */
const curve = (temp: number, values: number[]) => {
  'worklet'
  if (!(temp > T[0]!)) return values[0]!
  for (let i = 1; i < T.length; i++) {
    if (temp <= T[i]!) {
      const f = (temp - T[i - 1]!) / (T[i]! - T[i - 1]!)
      return values[i - 1]! + (values[i]! - values[i - 1]!) * f
    }
  }
  return values[values.length - 1]!
}

/** Body size, as a share of the system's largest body. */
export const bodyScale = (t: number) => {
  'worklet'
  return curve(t, [0.6, 0.66, 0.7, 0.72, 0.84, 0.9, 1, 1])
}
/** 1 = cold planet, 0 = star; cross-fades between 25 and 35. */
export const planetMix = (t: number) => {
  'worklet'
  return curve(t, [1, 1, 0.5, 0, 0, 0, 0, 0])
}
/** The halo's strength. */
export const glowOf = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0.12, 0.22, 0.55, 0.65, 0.85, 1])
}
/** Corona (rays) strength. */
export const coronaOf = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0, 0.12, 0.6, 0.7, 0.95, 1])
}
/** Flares off the limb. */
export const flaresOf = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0, 0, 0.15, 0.35, 0.9, 1])
}
/** Horizontal lens glow across a giant. */
export const lensOf = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0, 0, 0, 0, 0.35, 1])
}
/** The star's palette: ember (cooling) under sun under giant; these are the sun and giant layers' opacities. */
export const sunMix = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0, 0.15, 1, 1, 1, 1])
}
export const giantMix = (t: number) => {
  'worklet'
  return curve(t, [0, 0, 0, 0, 0, 0.35, 1, 1])
}

/** Coin orbit speed (x the base): slowest for a cold planet (1/1.6), fastest for a giant. */
export const COLD_SLOWDOWN = 1.6
export const orbitSpeedOf = (t: number) => curve(t, [1 / COLD_SLOWDOWN, 0.72, 0.78, 0.82, 1, 1.08, 1.25, 1.35])

/** Which layers a body needs at all, over the temperatures it will show (a morph covers a range). */
export function bodyLayers(from: number, to: number) {
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  return { planet: lo < 35, star: hi > 25, corona: hi > 32, lens: hi > 85 }
}

/** Morph only when the score moved at least this much since the last visit. */
export const MORPH_MIN_CHANGE = 1
export const MORPH_MS = 1_600

const KEY = 'narrative-baskets:seen-heat:v1'
let seen: Record<string, number> | null = null

async function load(): Promise<Record<string, number>> {
  if (seen) return seen
  try {
    seen = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, number>
  } catch {
    seen = {}
  }
  return seen
}

/**
 * The temperature this theme had on the last theme-screen visit (null on the first), and records the current one,
 * so the morph plays once per change.
 */
export async function swapSeenTemperature(id: string, now: number): Promise<number | null> {
  const s = await load()
  const prev = s[id] ?? null
  s[id] = now
  void AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => undefined)
  return prev != null && Math.abs(prev - now) >= MORPH_MIN_CHANGE ? prev : null
}

/** Tests. */
export function resetSeenTemperatures() {
  seen = null
}

/** The theme screen's morph start: the temperature at the last visit when it changed since (else null). */
export function useMorphFrom(id: string | undefined, temperature: number | null | undefined): number | null {
  const [from, setFrom] = useState<{ key: string; value: number | null } | null>(null)
  const key = id != null && temperature != null ? `${id}:${temperature}` : null
  useEffect(() => {
    if (key == null || id == null || temperature == null) return
    let live = true
    void swapSeenTemperature(id, temperature).then((v) => {
      if (live) setFrom({ key, value: v })
    })
    return () => {
      live = false
    }
  }, [key, id, temperature])
  return from?.key === key ? from.value : null
}

/**
 * The body's temperature as a shared value (UI thread): it glides to `target`, and when `morphFrom` arrives (the
 * theme screen, heat changed since the last visit) it morphs once from there. Instant with reduce motion.
 */
export function useTemperature(
  target: number,
  morphFrom: number | null | undefined,
  motion: boolean,
): SharedValue<number> {
  const temp = useSharedValue(morphFrom != null && motion ? morphFrom : target)
  useEffect(() => {
    if (!motion) return temp.set(target)
    if (morphFrom != null) temp.set(morphFrom)
    if (temp.get() !== target) temp.set(withTiming(target, { duration: MORPH_MS, easing: Easing.inOut(Easing.cubic) }))
  }, [motion, morphFrom, target, temp])
  return temp
}
