import { vi } from 'vitest'

// Native Expo modules the app imports: in-memory stand-ins for tests.
const secure = new Map<string, string>()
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
