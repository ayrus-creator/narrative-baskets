import AsyncStorage from '@react-native-async-storage/async-storage'
import type { WidgetTaskHandlerProps } from 'react-native-android-widget'
import { api } from '@/lib/api'
import { vsSolana } from '@/lib/format'
import { themeLine, themeOfTheDay } from '@/lib/summary'
import { BASKETS_WIDGET, readWidgetData, THEME_WIDGET, ThemeWidgetData, writeWidgetData } from '@/widgets/widget-data'
import { MyBasketsWidget, ThemeOfTheDayWidget } from '@/widgets/widgets'

/** The latest buyable themes from the server, as the Theme of the day widget shows them; null on failure. */
export async function fetchThemeOfTheDay(fetcher?: typeof fetch): Promise<ThemeWidgetData | null> {
  try {
    const r = await api.narratives(fetcher)
    const n = themeOfTheDay(r.narratives)
    return n
      ? { name: n.name, line: themeLine(n), vs: vsSolana(n.heat.relativeStrength), updatedAt: r.updatedAt }
      : null
  } catch {
    return null
  }
}

/**
 * Runs headless when a widget is added, resized or due for an update (every 30 min, app.json). My baskets
 * reads what the app last wrote; Theme of the day fetches the latest themes (falling back to the last ones).
 * Clicks use OPEN_APP, which the library handles natively.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const { widgetAction, widgetInfo } = props
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return
  const data = await readWidgetData(AsyncStorage)
  if (widgetInfo.widgetName === BASKETS_WIDGET) {
    props.renderWidget(<MyBasketsWidget data={data.baskets} />)
  } else if (widgetInfo.widgetName === THEME_WIDGET) {
    // Draw what we have right away, then the fresh theme.
    props.renderWidget(<ThemeOfTheDayWidget data={data.theme} />)
    const fresh = await fetchThemeOfTheDay()
    if (fresh) {
      await writeWidgetData(AsyncStorage, { theme: fresh }).catch(() => undefined)
      props.renderWidget(<ThemeOfTheDayWidget data={fresh} />)
    }
  }
}
