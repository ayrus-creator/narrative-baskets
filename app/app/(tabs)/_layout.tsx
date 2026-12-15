import { Tabs } from 'expo-router/js-tabs'
import { GlassTabBar } from '@/components/tab-bar'
import { fonts, palette } from '@/components/theme'

/** The four tabs. Detail screens (basket, coin, buy, cash out…) push over all of this from the root stack. */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(p) => <GlassTabBar {...p} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
        animation: 'fade',
        headerStyle: { backgroundColor: 'transparent' },
        headerTintColor: palette.text,
        headerTitleStyle: { fontFamily: fonts.display, fontSize: 18, color: palette.text },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="explore" options={{ title: 'Explore' }} />
      <Tabs.Screen name="baskets" options={{ title: 'Orbits' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  )
}
