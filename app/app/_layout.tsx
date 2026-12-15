import AsyncStorage from '@react-native-async-storage/async-storage'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { ErrorBoundary } from '@/components/error-boundary'
import { BookSync } from '@/components/book-sync'
import { BookKeeper, GuardianNotifier } from '@/components/guardian'
import { Intro } from '@/components/intro'
import { RING_BG_TURN_MS, SpaceBackground } from '@/components/space-background'
import { fonts, palette } from '@/components/theme'
import { useAppFonts } from '@/lib/fonts'
import {
  INTRO_FAILSAFE_MS,
  IntroTimeline,
  SHORT_INTRO,
  SPLASH_FADE_MS,
  claimIntro,
  introTimeline,
  markIntroSeen,
} from '@/lib/intro'
import { useBackgroundClock } from '@/lib/orbit'
import { useMotion } from '@/lib/motion'

// Keep the splash up until the letters' font and the ring's coins are ready, so the intro never opens on black.
void SplashScreen.preventAutoHideAsync().catch(() => undefined)
// The splash's "ORBIT" sits exactly on the intro's first frame; it fades out over the stars, then the word grows.
SplashScreen.setOptions({ fade: true, duration: SPLASH_FADE_MS })
/** The splash hides by now even if something is slow (no logo is worth a frozen launch). */
const SPLASH_MAX_MS = 2_500

export default function RootLayout() {
  // Wait for the fonts (a moment, from the app bundle) so text doesn't jump; on failure the system font is used.
  const ready = useAppFonts()
  const motion = useMotion()
  // The intro plays once per cold start (not on resume, not when the providers remount on a mode switch).
  const [intro, setIntro] = useState(claimIntro)
  // Full on the first launch ever, short after; read before the intro mounts (with the splash still up).
  const [timeline, setTimeline] = useState<IntroTimeline | null>(null)
  useEffect(() => {
    if (!intro) return
    void introTimeline(AsyncStorage).then((t) => {
      setTimeline(t)
      // Seen as soon as it starts: the long version is for the very first launch only.
      void markIntroSeen(AsyncStorage)
    })
    // Storage slow or stuck: the short intro rather than a hidden app.
    const id = setTimeout(() => setTimeline((t) => t ?? SHORT_INTRO), 1_000)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Intro state lives here (not in module scope), so a hot reload or remount can't leave the app hidden.
  const pose = useSharedValue(intro ? 0 : 1)
  const show = useSharedValue(intro ? 0 : 1)
  // The intro's first frame is the splash: the word already showing, at the splash's size.
  const letters = useSharedValue(intro ? 1 : 0)
  const grow = useSharedValue(intro ? 0 : 1)
  const flip = useSharedValue(intro ? 0 : 1)
  const gather = useSharedValue(intro ? 0 : 1)
  const active = useSharedValue(intro ? 1 : 0)
  const appFade = useSharedValue(intro ? 0 : 1)
  const [introValues] = useState(() => ({ pose, show, letters, grow, flip, gather, active }))
  // The background's clock: it never stops for scrolls or transitions (only in the background / reduce motion).
  const ringClock = useBackgroundClock(RING_BG_TURN_MS)
  // The splash hides once the background can draw the intro (or after SPLASH_MAX_MS).
  const [splashDone, setSplashDone] = useState(false)
  const hideSplash = useCallback(() => {
    setSplashDone(true)
    void SplashScreen.hideAsync().catch(() => undefined)
  }, [])
  useEffect(() => {
    const id = setTimeout(hideSplash, SPLASH_MAX_MS)
    return () => clearTimeout(id)
  }, [hideSplash])
  const appStyle = useAnimatedStyle(() => ({ opacity: appFade.value }))
  // Failsafe: whatever happens to the intro, the app shows.
  useEffect(() => {
    if (!intro) return
    const id = setTimeout(() => {
      pose.set(1)
      show.set(1)
      active.set(0)
      appFade.set(1)
      setIntro(false)
    }, INTRO_FAILSAFE_MS + SPLASH_MAX_MS)
    return () => clearTimeout(id)
  }, [intro, pose, show, active, appFade])
  // The window behind every screen (runtime call; the splash colour in app.json is native config).
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined)
  }, [])
  if (!ready) return <View style={{ flex: 1, backgroundColor: palette.bg }} />
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {/* Space behind every screen, mounted once here (outside the providers, which remount on a mode switch) so
          it never remounts between tabs or pushes. */}
      <SpaceBackground clock={ringClock} intro={introValues} onReady={ready ? hideSplash : undefined} />
      <ErrorBoundary>
        <AppProviders>
          <GuardianNotifier />
          <BookKeeper />
          <BookSync />
          {/* The app, faded in by the intro (Home loads underneath meanwhile). */}
          <Animated.View style={[StyleSheet.absoluteFill, appStyle]} pointerEvents={intro ? 'none' : 'auto'}>
            <ErrorBoundary>
              <Stack
                screenOptions={{
                  // Native stack: transitions run natively, off the JS thread; screens are see-through, so the
                  // space background (which keeps moving) shows behind them.
                  headerStyle: { backgroundColor: 'transparent' },
                  headerShadowVisible: false,
                  headerTintColor: palette.text,
                  headerTitleStyle: { fontFamily: fonts.display, fontSize: 18, color: palette.text },
                  contentStyle: { backgroundColor: 'transparent' },
                  animation: motion ? 'slide_from_right' : 'fade',
                  animationDuration: 260,
                  gestureEnabled: false,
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
          {intro && splashDone && timeline ? (
            <Intro values={introValues} appFade={appFade} timeline={timeline} onDone={() => setIntro(false)} />
          ) : null}
          <StatusBar style="light" />
        </AppProviders>
      </ErrorBoundary>
    </View>
  )
}
