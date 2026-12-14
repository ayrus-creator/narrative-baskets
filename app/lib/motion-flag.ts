/** Test override for lib/motion.ts (kept apart so test setup can set it without loading reanimated). */
let forced: boolean | null = null

export function setMotionOverride(on: boolean | null) {
  forced = on
}

export const motionOverride = () => forced
