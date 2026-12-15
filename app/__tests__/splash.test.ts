import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SPACE_GRADIENT } from '@/components/space-background'
import {
  INTRO_FLIP_AT,
  INTRO_GROW_AT,
  INTRO_GROW_MS,
  SPLASH_CANVAS_DP,
  SPLASH_FADE_MS,
  SPLASH_LETTER_DP,
  SPLASH_PX_PER_DP,
  letterSizeAt,
} from '@/lib/intro'

const root = join(__dirname, '..')
const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo
const splash = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1]
/** A PNG's width and height, from its IHDR chunk. */
const pngSize = (file: string) => {
  const b = readFileSync(join(root, file))
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

describe('splash flows into the intro', () => {
  it('shows the generated ORBIT image over the whole 288 dp icon canvas, on space black', () => {
    expect(splash.image).toBe('./assets/images/splash-icon.png')
    // The image covers the icon canvas exactly, so its word lands where the intro draws it (the screen centre).
    expect(splash.imageWidth).toBe(SPLASH_CANVAS_DP)
    expect(pngSize('assets/images/splash-icon.png')).toEqual([
      SPLASH_CANVAS_DP * SPLASH_PX_PER_DP,
      SPLASH_CANVAS_DP * SPLASH_PX_PER_DP,
    ])
    expect(splash.backgroundColor).toBe(SPACE_GRADIENT[0])
    expect(splash.dark.backgroundColor).toBe(SPACE_GRADIENT[0])
  })

  it("opens the word at the splash's size, then grows it to the intro's before the letters flip", () => {
    expect(letterSizeAt(0, 63)).toBe(SPLASH_LETTER_DP)
    expect(letterSizeAt(1, 63)).toBe(63)
    expect(INTRO_GROW_AT).toBeGreaterThanOrEqual(SPLASH_FADE_MS)
    expect(INTRO_GROW_AT + INTRO_GROW_MS).toBeLessThanOrEqual(INTRO_FLIP_AT)
  })

  it('has an Orbit app icon and adaptive icon on space black', () => {
    expect(app.android.adaptiveIcon.backgroundColor).toBe(SPACE_GRADIENT[0])
    expect(pngSize('assets/images/icon.png')).toEqual([1024, 1024])
    for (const f of ['foreground', 'background', 'monochrome'])
      expect(pngSize(`assets/images/android-icon-${f}.png`)).toEqual([1024, 1024])
  })
})
