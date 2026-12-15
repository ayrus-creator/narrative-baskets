import { useEffect } from 'react'
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useMotion } from '@/lib/motion'
import { useAppActive, useRingsHeld, useScreenFocused } from '@/lib/ring-pause'
import { useIsScrolling } from '@/lib/scroll-activity'

/**
 * The one orbital motion of the app: the background coin ring and every planet's moons move with these. A body at
 * angle `a` on an ellipse (rx, ry), tilted by `tilt` radians, is in front of the centre when sin(a) > 0.
 */

export interface Pt {
  x: number
  y: number
}

/** Depth at angle `a`: 1 at the front of the ellipse, 0 at the back. */
export function orbitDepth(a: number): number {
  'worklet'
  return (Math.sin(a) + 1) / 2
}

/** Scale, opacity and a body's own Y-axis turn at angle `a`. */
export function orbitPose(a: number) {
  'worklet'
  const d = orbitDepth(a)
  return {
    depth: d,
    scale: 0.55 + 0.45 * d,
    opacity: 0.28 + 0.72 * d * d,
    // Face-on at the front and the back, edge-on at the sides.
    turn: Math.max(0.07, Math.abs(Math.sin(a))),
  }
}

/** Offset from the centre of a body at angle `a` on a tilted ellipse. */
export function orbitPoint(a: number, rx: number, ry: number, tilt: number): Pt {
  'worklet'
  const x = Math.cos(a) * rx
  const y = Math.sin(a) * ry
  const c = Math.cos(tilt)
  const s = Math.sin(tilt)
  return { x: x * c - y * s, y: x * s + y * c }
}

/**
 * zIndex for a body: behind the planet (50) at the back, in front at the front. In 8 steps rather than every
 * frame, so the stacking order (a slower prop than transform and opacity) changes only a few times a turn.
 */
export function orbitZ(a: number): number {
  'worklet'
  const d = orbitDepth(a)
  return d >= 0.5 ? 51 + Math.round((d - 0.5) * 8) : 49 - Math.round((0.5 - d) * 8)
}

/** A point on the quadratic Bézier p0 -> p2 bending towards p1. */
export function bezier(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  'worklet'
  const u = 1 - t
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  }
}

export function lerp(a: number, b: number, t: number): number {
  'worklet'
  return a + (b - a) * t
}

/** Where a system rests with reduce motion: the first body at the front. */
export const ORBIT_REST = Math.PI / 2

/**
 * The orbit clock: an angle turning once per `turnMs`, on the UI thread. It stops while the screen isn't focused,
 * the app is in the background, a list is scrolling (lib/scroll-activity), `paused` is set, or reduce motion is
 * on; background systems (`yieldToShows`) also stop while a big animation holds the rings.
 */
export function useOrbitClock({
  turnMs,
  paused = false,
  yieldToShows = false,
  turns = 1,
}: {
  turnMs: number
  paused?: boolean
  yieldToShows?: boolean
  /**
   * Turns per loop. A loop restarts where it began, so a body moving at k times the clock is seamless only when
   * k x turns is whole: systems whose moons move at n/8 of the clock use turns = 8.
   */
  turns?: number
}): SharedValue<number> {
  const motion = useMotion()
  const focused = useScreenFocused()
  const active = useAppActive()
  const held = useRingsHeld()
  const scrolling = useIsScrolling()
  const running = motion && focused && active && !scrolling && !paused && !(yieldToShows && held)
  const t = useSharedValue(ORBIT_REST)
  useEffect(() => {
    if (!running) return
    // From wherever it stopped: one full turn, repeated (a turn ends where it began, so the loop is seamless).
    const from = t.get()
    t.set(withRepeat(withTiming(from + Math.PI * 2 * turns, { duration: turnMs * turns, easing: Easing.linear }), -1))
    return () => cancelAnimation(t)
  }, [running, t, turnMs, turns])
  return t
}

/**
 * The background's clock: it never stops for scrolling, transitions or shows; only when the app is in the
 * background or reduce motion is on.
 */
export function useBackgroundClock(turnMs: number): SharedValue<number> {
  const motion = useMotion()
  const active = useAppActive()
  const running = motion && active
  const t = useSharedValue(ORBIT_REST)
  useEffect(() => {
    if (!running) return
    const from = t.get()
    t.set(withRepeat(withTiming(from + Math.PI * 2, { duration: turnMs, easing: Easing.linear }), -1))
    return () => cancelAnimation(t)
  }, [running, t, turnMs])
  return t
}
