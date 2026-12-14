import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { View } from 'react-native'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { BookSync } from '@/components/book-sync'
import { GuardianNotifier } from '@/components/guardian'
import { fonts, palette } from '@/components/theme'
import { useAppFonts } from '@/lib/fonts'

export default function RootLayout() {
  // Wait for the fonts (a moment, from the app bundle) so text doesn't jump; on failure the system font is used.
  const ready = useAppFonts()
  // The window behind every screen (runtime call; the splash colour in app.json is native config).
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined)
  }, [])
  if (!ready) return <View style={{ flex: 1, backgroundColor: palette.bg }} />
  return (
    <AppProviders>
      <GuardianNotifier />
      <BookSync />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.bg },
          headerShadowVisible: false,
          headerTintColor: palette.text,
          headerTitleStyle: { fontFamily: fonts.display, fontSize: 18, color: palette.text },
          contentStyle: { backgroundColor: palette.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="basket/[id]" options={{ title: 'Basket' }} />
        <Stack.Screen name="coin/[id]" options={{ title: 'Coin' }} />
        <Stack.Screen name="buy/[id]" options={{ title: 'Buy' }} />
        <Stack.Screen name="demo-buy/[id]" options={{ title: 'Buy (demo)' }} />
        <Stack.Screen name="portfolio" options={{ title: 'My baskets' }} />
        <Stack.Screen name="cashout/[id]" options={{ title: 'Cash out (demo)' }} />
        <Stack.Screen name="rejected/[id]" options={{ title: 'Coins left out' }} />
        <Stack.Screen name="watchlist/[id]" options={{ title: 'Watchlist theme' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="debug" options={{ title: 'Wallet test' }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}
