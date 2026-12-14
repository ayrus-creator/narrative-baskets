import { useReducedMotion } from 'react-native-reanimated'
import { motionOverride } from '@/lib/motion-flag'

export { setMotionOverride } from '@/lib/motion-flag'

/**
 * Whether to play decorative motion (spins, shine, flights, confetti, count-ups, staggered entrances).
 * Off when the phone's "Remove animations" / reduce-motion setting is on. Tests turn it off globally
 * (test/setup.ts) so screens show their final state at once; animation tests turn it back on.
 */
export function useMotion(): boolean {
  const reduced = useReducedMotion()
  return motionOverride() ?? !reduced
}
