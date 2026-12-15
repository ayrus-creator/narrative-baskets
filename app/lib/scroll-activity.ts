import { useEffect, useMemo, useSyncExternalStore } from 'react'

/**
 * One shared "a list is scrolling" signal. Every ScrollView / FlatList spreads `useScrollPause()` on itself; while
 * any of them is being dragged or flung, the decorative motion (the space background, orbits, shine sweeps)
 * holds still, and it starts again RESUME_MS after the last one stops. That leaves the UI thread to the scroll.
 */
export const RESUME_MS = 600

let active = 0
let scrolling = false
const listeners = new Set<() => void>()

function set(v: boolean) {
  if (scrolling === v) return
  scrolling = v
  listeners.forEach((l) => l())
}

export const isScrolling = () => scrolling

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** True while any list is scrolling (and for RESUME_MS after). */
export function useIsScrolling(): boolean {
  return useSyncExternalStore(subscribe, isScrolling, isScrolling)
}

/** One scroller's part in the signal: busy from drag start until its fling ends (plus RESUME_MS). */
export function scrollSource() {
  let busy = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const begin = () => {
    cancel()
    if (!busy) {
      busy = true
      active += 1
    }
    set(true)
  }
  const done = () => {
    timer = null
    if (!busy) return
    busy = false
    active -= 1
    if (active === 0) set(false)
  }
  // After a drag ends a fling may follow (it cancels this); after a fling ends, wait the same.
  const end = () => {
    cancel()
    timer = setTimeout(done, RESUME_MS)
  }
  return {
    onScrollBeginDrag: begin,
    onMomentumScrollBegin: begin,
    onScrollEndDrag: end,
    onMomentumScrollEnd: end,
    dispose: () => {
      cancel()
      done()
    },
  }
}

/** Props for a ScrollView or FlatList: `<ScrollView {...useScrollPause()}>`. Stable across renders. */
export function useScrollPause() {
  const src = useMemo(() => scrollSource(), [])
  useEffect(() => src.dispose, [src])
  return useMemo(
    () => ({
      onScrollBeginDrag: src.onScrollBeginDrag,
      onMomentumScrollBegin: src.onMomentumScrollBegin,
      onScrollEndDrag: src.onScrollEndDrag,
      onMomentumScrollEnd: src.onMomentumScrollEnd,
    }),
    [src],
  )
}
