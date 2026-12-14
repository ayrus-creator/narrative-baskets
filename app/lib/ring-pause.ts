import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { NavigationContext } from 'expo-router/react-navigation'

/**
 * Pauses every coin ring while a big animation runs (buy preview reveal, the coins flying into the basket, cash
 * out): `useHoldRings(true)` in the animating component. A count, so overlapping holds work.
 */
let holds = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function holdRings(): () => void {
  holds += 1
  emit()
  let released = false
  return () => {
    if (released) return
    released = true
    holds -= 1
    emit()
  }
}

export const ringsHeld = () => holds > 0

export function useRingsHeld(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    ringsHeld,
    ringsHeld,
  )
}

/** Holds the rings while `on` (and mounted). */
export function useHoldRings(on = true) {
  useEffect(() => (on ? holdRings() : undefined), [on])
}

/** Whether this screen is the focused one; true outside a navigator (tests, previews). */
export function useScreenFocused(): boolean {
  const nav = useContext(NavigationContext)
  const [focused, setFocused] = useState(() => nav?.isFocused() ?? true)
  useEffect(() => {
    if (!nav) return
    const offFocus = nav.addListener('focus', () => setFocused(true))
    const offBlur = nav.addListener('blur', () => setFocused(false))
    return () => {
      offFocus()
      offBlur()
    }
  }, [nav])
  return focused
}

/** False while the app is in the background. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'))
    return () => sub.remove()
  }, [])
  return active
}
