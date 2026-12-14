import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'

export default function RootLayout() {
  return (
    <AppProviders>
      <Stack>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="basket/[id]" options={{ title: 'Basket' }} />
        <Stack.Screen name="buy/[id]" options={{ title: 'Buy' }} />
        <Stack.Screen name="demo-buy/[id]" options={{ title: 'Buy (demo)' }} />
        <Stack.Screen name="portfolio" options={{ title: 'My baskets' }} />
        <Stack.Screen name="debug" options={{ title: 'Wallet test' }} />
      </Stack>
      <StatusBar style="auto" />
    </AppProviders>
  )
}
