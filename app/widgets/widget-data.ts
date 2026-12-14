import type { KeyValueStore } from '@/lib/mwa'

/**
 * What the home-screen widgets show. The app writes it (components/widget-sync.tsx) already formatted in the
 * chosen currency, with "hide amounts" applied; the widget task handler (widgets/task-handler.tsx) only reads.
 */
export const BASKETS_WIDGET = 'MyBaskets'
export const THEME_WIDGET = 'ThemeOfTheDay'
export const WIDGET_DATA_KEY = 'narrative-baskets:widget:v1'

export interface BasketsWidgetData {
  /** "$12.40" or "****" */
  value: string
  /** "+$0.31 (+2.5%) today", or null when unknown. */
  today: string | null
  /** Colour of `today`. */
  trend: 'up' | 'down' | 'flat'
  /** "3 baskets · demo" */
  caption: string
  updatedAt: string
}

export interface ThemeWidgetData {
  name: string
  /** "Rising · 5 safe coins: JUP · RAY · …" */
  line: string
  /** "+4.2% vs Solana this week" */
  vs: string | null
  updatedAt: string
}

export interface WidgetData {
  baskets?: BasketsWidgetData | null
  theme?: ThemeWidgetData | null
}

export async function readWidgetData(store: Pick<KeyValueStore, 'getItem'>): Promise<WidgetData> {
  try {
    const v = JSON.parse((await store.getItem(WIDGET_DATA_KEY)) ?? '{}') as WidgetData
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export async function writeWidgetData(store: KeyValueStore, patch: WidgetData): Promise<WidgetData> {
  const next = { ...(await readWidgetData(store)), ...patch }
  await store.setItem(WIDGET_DATA_KEY, JSON.stringify(next))
  return next
}
