import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { BookSync } from '@/components/book-sync'
import { GuardianNotifier } from '@/components/guardian'

export default function RootLayout() {
  return (
    <AppProviders>
      <GuardianNotifier />
      <BookSync />
      <Stack>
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
      <StatusBar style="auto" />
    </AppProviders>
  )
}
