import { beforeAll, vi } from 'vitest'

// Native Expo modules the app imports: in-memory stand-ins for tests.
const secure = new Map<string, string>()
// Skia draws on the GPU, which tests don't have: canvases render as plain views; the drawing API is a no-op stand-in.
vi.mock('@shopify/react-native-skia', async () => {
  const React = await import('react')
  const { View } = await import('react-native')
  const deep = (): unknown =>
    new Proxy(function () {}, {
      get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
      apply: () => deep(),
    })
  const Skia = new Proxy({}, { get: (_t, k) => (k === 'Data' ? { fromURI: async () => deep() } : deep()) })
  return {
    Skia,
    TileMode: deep(),
    BlendMode: deep(),
    BlurStyle: deep(),
    useFont: () => null,
    Canvas: ({ style }: { style?: object }) => React.createElement(View, { testID: 'skia-canvas', style }),
    Picture: () => null,
  }
})

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (k: string) => secure.get(k) ?? null),
  setItemAsync: vi.fn(async (k: string, v: string) => void secure.set(k, v)),
  deleteItemAsync: vi.fn(async (k: string) => void secure.delete(k)),
  __store: secure,
}))

vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { WEEKLY: 'weekly' },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => null),
  getPermissionsAsync: vi.fn(async () => ({ granted: true })),
  requestPermissionsAsync: vi.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: vi.fn(async () => 'id'),
  cancelScheduledNotificationAsync: vi.fn(async () => undefined),
}))

// Home-screen widgets: record update requests; widget components render as plain elements.
vi.mock('react-native-android-widget', () => ({
  requestWidgetUpdate: vi.fn(async () => undefined),
  requestPinWidget: vi.fn(async () => true),
  registerWidgetTaskHandler: vi.fn(),
  FlexWidget: (p: { children?: unknown }) => p.children ?? null,
  TextWidget: () => null,
}))

vi.mock('react-native-view-shot', () => ({
  captureRef: vi.fn(async () => 'file:///tmp/card.png'),
}))

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => true),
  shareAsync: vi.fn(async () => undefined),
}))

// Animation and effects libraries (installed for the design pass): render children, or nothing, without native code.
vi.mock('lottie-react-native', () => ({ default: () => null }))
// The vendored React Navigation pulls native Expo modules in; screens are rendered without a navigator here.
vi.mock('expo-router/react-navigation', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext(undefined) }
})
vi.mock('expo-image', async () => {
  const { Image: RNImage } = await import('react-native')
  const { createElement } = await import('react')
  const Image = Object.assign(
    ({ source, ...p }: { source?: unknown; [k: string]: unknown }) =>
      createElement(RNImage, { ...p, source: typeof source === 'string' ? { uri: source } : source } as never),
    { prefetch: vi.fn(async () => true) },
  )
  return { Image }
})
vi.mock('@rive-app/react-native', () => {
  const names = new Proxy({}, { get: (_t, k) => k })
  return {
    RiveView: () => null,
    NitroRiveView: () => null,
    useRive: () => ({ riveViewRef: null, setHybridRef: () => undefined }),
    useRiveFile: () => ({ riveFile: null, isLoading: false, error: null }),
    Fit: names,
    Alignment: names,
  }
})
vi.mock('expo-blur', () => ({ BlurView: (p: { children?: unknown }) => p.children ?? null }))
vi.mock('expo-linear-gradient', () => ({ LinearGradient: (p: { children?: unknown }) => p.children ?? null }))
vi.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy', Rigid: 'rigid', Soft: 'soft' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  impactAsync: vi.fn(async () => undefined),
  notificationAsync: vi.fn(async () => undefined),
  selectionAsync: vi.fn(async () => undefined),
}))

// Decorative motion off: screens render their final state at once (animation tests turn it back on).
import { setMotionOverride } from '@/lib/motion-flag'
setMotionOverride(false)

// Coin tints: overrides only; never ask the server for logo colours in tests. Imported once the React Native
// test environment is up (a top-level import here would load react-native before it).
beforeAll(async () => (await import('@/lib/coin-colors')).setCoinColorFetching(false))
