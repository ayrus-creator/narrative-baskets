import { Stack } from 'expo-router/js-stack'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { ErrorBoundary } from '@/components/error-boundary'
import { BookSync } from '@/components/book-sync'
import { GuardianNotifier } from '@/components/guardian'
import { Intro } from '@/components/intro'
import { RING_BG_TURN_MS, SpaceBackground } from '@/components/space-background'
import { fonts, palette } from '@/components/theme'
import { useAppFonts } from '@/lib/fonts'
import { INTRO_FAILSAFE_MS, claimIntro } from '@/lib/intro'
import { useOrbitClock } from '@/lib/orbit'
import { useMotion } from '@/lib/motion'
import { fadeInterpolator, fadeSpec, vaultInterpolator, vaultSpec } from '@/lib/transitions'

export default function RootLayout() {
  // Wait for the fonts (a moment, from the app bundle) so text doesn't jump; on failure the system font is used.
  const ready = useAppFonts()
  const motion = useMotion()
  // The intro plays once per cold start (not on resume, not when the providers remount on a mode switch).
  const [intro, setIntro] = useState(claimIntro)
  // Intro state lives here (not in module scope), so a hot reload or remount can't leave the app hidden.
  const pose = useSharedValue(intro ? 0 : 1)
  const show = useSharedValue(intro ? 0 : 1)
  const appFade = useSharedValue(intro ? 0 : 1)
  const [introValues] = useState(() => ({ pose, show }))
  // One clock for the background ring and the intro's letter-coins (they hand over in the same spot).
  const ringClock = useOrbitClock({ turnMs: RING_BG_TURN_MS, yieldToShows: true })
  const appStyle = useAnimatedStyle(() => ({ opacity: appFade.value }))
  // Failsafe: whatever happens to the intro, the app shows.
  useEffect(() => {
    if (!intro) return
    const id = setTimeout(() => {
      pose.set(1)
      show.set(1)
      appFade.set(1)
      setIntro(false)
    }, INTRO_FAILSAFE_MS)
    return () => clearTimeout(id)
  }, [intro, pose, show, appFade])
  // The window behind every screen (runtime call; the splash colour in app.json is native config).
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined)
  }, [])
  if (!ready) return <View style={{ flex: 1, backgroundColor: palette.bg }} />
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {/* Space behind every screen, mounted once here (outside the providers, which remount on a mode switch) so
          it never remounts between tabs or pushes. */}
      <SpaceBackground clock={ringClock} intro={introValues} />
      <ErrorBoundary>
        <AppProviders>
          <GuardianNotifier />
          <BookSync />
          {/* The app, faded in by the intro (Home loads underneath meanwhile). */}
          <Animated.View style={[StyleSheet.absoluteFill, appStyle]} pointerEvents={intro ? 'none' : 'auto'}>
            <ErrorBoundary>
              <Stack
                screenOptions={{
                  headerStyle: { backgroundColor: 'transparent', elevation: 0, shadowOpacity: 0, borderBottomWidth: 0 },
                  headerTintColor: palette.text,
                  headerTitleStyle: { fontFamily: fonts.display, fontSize: 18, color: palette.text },
                  headerMode: 'screen',
                  // Transparent, so the space background shows through.
                  cardStyle: { backgroundColor: 'transparent' },
                  // New screens slide up on a spring while the one below scales to 0.94 and fades; a cross-fade with reduce
                  // motion. No dimming overlay: cards are see-through, and it would darken the space behind them.
                  cardOverlayEnabled: false,
                  gestureEnabled: false,
                  ...(motion
                    ? { cardStyleInterpolator: vaultInterpolator, transitionSpec: vaultSpec }
                    : { cardStyleInterpolator: fadeInterpolator, transitionSpec: fadeSpec }),
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="basket/[id]" options={{ title: 'Orbit' }} />
                <Stack.Screen name="coin/[id]" options={{ title: 'Coin' }} />
                <Stack.Screen name="buy/[id]" options={{ title: 'Launch into orbit' }} />
                <Stack.Screen name="demo-buy/[id]" options={{ title: 'Launch (demo)' }} />
                <Stack.Screen name="cashout/[id]" options={{ title: 'Leave orbit (demo)' }} />
                <Stack.Screen name="rejected/[id]" options={{ title: 'Couldn’t hold orbit' }} />
                <Stack.Screen name="watchlist/[id]" options={{ title: 'Forming planet' }} />
                <Stack.Screen name="debug" options={{ title: 'Wallet test' }} />
              </Stack>
            </ErrorBoundary>
          </Animated.View>
          {intro ? (
            <Intro values={introValues} appFade={appFade} clock={ringClock} onDone={() => setIntro(false)} />
          ) : null}
          <StatusBar style="light" />
        </AppProviders>
      </ErrorBoundary>
    </View>
  )
}
