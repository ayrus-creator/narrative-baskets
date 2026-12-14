/**
 * "Crimson Chrome": the app's palette, fonts and type scale. Every screen reads colours from here
 * (through `colors` in components/ui.tsx), so the look changes in one place.
 */
export const palette = {
  bg: '#010001',
  bg2: '#0A0101',
  surface: '#140406',
  border: 'rgba(255,255,255,0.06)',
  /** The light top edge of glass. */
  borderTop: 'rgba(255,255,255,0.14)',
  crimson: '#D10216',
  crimson2: '#DE2B50',
  wine: '#5F0213',
  wine2: '#A00116',
  warm: '#E9591C',
  warm2: '#EF9958',
  text: '#F5F0F0',
  /** #DCD7D7 at 60%. */
  text2: 'rgba(220,215,215,0.6)',
  gain: '#3DDC97',
  loss: '#FF5468',
  /**
   * Crimson for text and outlines on the dark background: plain #D10216 is under 4.5:1 there, this tint is
   * about 6:1. Fills and gradients use the real crimson.
   */
  crimsonInk: '#FF6B81',
} as const

/** Primary gradient (buttons, active tabs). */
export const crimsonGradient = [palette.crimson, palette.crimson2] as const
/** Glass fill, over the surface. */
export const glassGradient = ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)'] as const

/**
 * Space Grotesk for numbers and headings, Inter for body text (loaded at runtime by lib/fonts.ts; until then
 * and if loading fails, the system font is used).
 */
export const fonts = {
  display: 'SpaceGrotesk_700Bold',
  displayMedium: 'SpaceGrotesk_500Medium',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
} as const

/** Smallest touch target (Android guideline 48 dp, WCAG 44). */
export const TAP = 48
