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
      </Stack>
      <StatusBar style="auto" />
    </AppProviders>
  )
}
