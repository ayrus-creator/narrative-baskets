import * as Haptics from 'expo-haptics'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { LinearGradient } from 'expo-linear-gradient'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Path } from 'react-native-svg'
import { crimsonGradient, fonts, palette } from '@/components/theme'
import { GlassFill } from '@/components/ui'
import { isLowEnd } from '@/lib/device'

/** Room under a tab's last card for the floating tab bar. */
export const TAB_CLEARANCE = 110

export type TabIconName = 'home' | 'explore' | 'baskets' | 'profile'

/** Line icons (24-unit grid). */
export function TabIcon({ name, color, size = 24 }: { name: TabIconName; color: string; size?: number }) {
  const s = { stroke: color, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'home' ? (
        <Path d="M3.5 10.5 12 3.8l8.5 6.7V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z" {...s} />
      ) : name === 'explore' ? (
        <>
          <Circle cx={12} cy={12} r={8.6} {...s} />
          <Path d="m15.6 8.4-2.2 5-5 2.2 2.2-5z" {...s} />
        </>
      ) : name === 'baskets' ? (
        <>
          {/* A planet with its orbit ring. */}
          <Circle cx={12} cy={12} r={4.6} {...s} />
          <Path d="M3.2 15.6c-1.2-1.9 2.4-5 8.1-7s10.6-1.9 11.6 0c.6 1.2-.6 2.9-3 4.6" {...s} />
          <Circle cx={19.2} cy={15.3} r={1.3} {...s} />
        </>
      ) : (
        <>
          <Circle cx={12} cy={8.2} r={4} {...s} />
          <Path d="M4.5 20.5c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6" {...s} />
        </>
      )}
    </Svg>
  )
}

/**
 * The floating glass tab bar: icons + labels, the active tab in a crimson gradient pill with crimson ink, a light
 * haptic on each tap. Detail screens push over the whole tab navigator, so it is out of sight during the buy,
 * confirmation, success and cash-out screens.
 */
const ICONS: Record<string, TabIconName> = { index: 'home', explore: 'explore', baskets: 'baskets', profile: 'profile' }

export function GlassTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: Math.max(insets.bottom, 10),
        borderRadius: 28,
        borderWidth: 1,
        borderColor: palette.border,
        borderTopColor: palette.borderTop,
        overflow: 'hidden',
        boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
      }}
      accessibilityRole="tablist"
    >
      {/* The one blur left on Android: a single view, and not on low-end phones. */}
      <GlassFill radius={28} blur={!isLowEnd()} />
      <View style={{ flexDirection: 'row', padding: 6, backgroundColor: 'rgba(10,1,1,0.55)' }}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key]!
          const label = typeof options.title === 'string' ? options.title : route.name
          const focused = state.index === index
          const icon = ICONS[route.name] ?? 'home'
          const onPress = () => {
            void Haptics.selectionAsync().catch(() => undefined)
            const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
            if (!focused && !e.defaultPrevented) navigateToTab(route.key)
          }
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 3 }}
            >
              <View
                style={{
                  width: 54,
                  height: 30,
                  borderRadius: 15,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  boxShadow: focused ? '0 0 16px rgba(222,43,80,0.55)' : undefined,
                }}
              >
                {focused ? (
                  <LinearGradient
                    colors={crimsonGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
                  />
                ) : null}
                <TabIcon name={icon} color={focused ? '#FFFFFF' : palette.text2} size={22} />
              </View>
              <Text
                style={{
                  color: focused ? palette.crimsonInk : palette.text2,
                  fontFamily: focused ? fonts.bodyBold : fonts.bodySemi,
                  fontSize: 11,
                  letterSpacing: 0.4,
                }}
              >
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}
