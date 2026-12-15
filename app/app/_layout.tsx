import { Stack } from 'expo-router/js-stack'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { BookSync } from '@/components/book-sync'
import { GuardianNotifier } from '@/components/guardian'
import { Intro } from '@/components/intro'
import { SpaceBackground } from '@/components/space-background'
import { fonts, palette } from '@/components/theme'
import { useAppFonts } from '@/lib/fonts'
import { claimIntro, introAppFade } from '@/lib/intro'
import { useMotion } from '@/lib/motion'
import { fadeInterpolator, fadeSpec, vaultInterpolator, vaultSpec } from '@/lib/transitions'

export default function RootLayout() {
  // Wait for the fonts (a moment, from the app bundle) so text doesn't jump; on failure the system font is used.
  const ready = useAppFonts()
  const motion = useMotion()
  // The intro plays once per cold start (not on resume, not when the providers remount on a mode switch).
  const [intro, setIntro] = useState(claimIntro)
  const appStyle = useAnimatedStyle(() => ({ opacity: introAppFade.value }))
  // The window behind every screen (runtime call; the splash colour in app.json is native config).
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined)
  }, [])
  if (!ready) return <View style={{ flex: 1, backgroundColor: palette.bg }} />
  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      {/* Space behind every screen, mounted once here (outside the providers, which remount on a mode switch) so
          it never remounts between tabs or pushes. */}
      <SpaceBackground />
      <AppProviders>
        <GuardianNotifier />
        <BookSync />
        {/* The app, faded in by the intro (Home loads underneath meanwhile). */}
        <Animated.View style={[StyleSheet.absoluteFill, appStyle]} pointerEvents={intro ? 'none' : 'auto'}>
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
        </Animated.View>
        {intro ? <Intro onDone={() => setIntro(false)} /> : null}
        <StatusBar style="light" />
      </AppProviders>
    </View>
  )
}
