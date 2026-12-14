import { useFonts } from 'expo-font'
import { fonts } from '@/components/theme'

/**
 * Loads the six weights the app uses at runtime with expo-font (already in the app; no native rebuild).
 * Only these files are bundled: the packages' index would pull in every weight.
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    [fonts.display]: require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
    [fonts.displayMedium]: require('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'),
    [fonts.body]: require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
    [fonts.bodyMedium]: require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
    [fonts.bodySemi]: require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
    [fonts.bodyBold]: require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
  })
  // A font that fails to load is not fatal: text falls back to the system font.
  return loaded || !!error
}
