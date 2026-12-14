import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { widgetTaskHandler } from '@/widgets/task-handler'
import { BASKETS_WIDGET, readWidgetData, THEME_WIDGET, writeWidgetData } from '@/widgets/widget-data'
import { MyBasketsWidget, ThemeOfTheDayWidget } from '@/widgets/widgets'

const info = (widgetName: string) => ({
  widgetName,
  widgetId: 1,
  width: 200,
  height: 120,
  screenInfo: { screenHeightDp: 800, screenWidthDp: 400, density: 3, densityDpi: 480, fontScale: 1 },
})
const BASKETS = {
  value: '$20.00',
  today: '+$2.00 (+11.1%) today',
  trend: 'up' as const,
  caption: '1 basket',
  updatedAt: '',
}

beforeEach(async () => {
  await AsyncStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

describe('home-screen widgets', () => {
  it('My baskets draws what the app last wrote', async () => {
    await writeWidgetData(AsyncStorage, { baskets: BASKETS })
    const renderWidget = vi.fn()
    await widgetTaskHandler({ widgetAction: 'WIDGET_UPDATE', widgetInfo: info(BASKETS_WIDGET), renderWidget })
    expect(renderWidget).toHaveBeenCalledTimes(1)
    const el = renderWidget.mock.calls[0]![0]
    expect(el.type).toBe(MyBasketsWidget)
    expect(el.props.data).toEqual(BASKETS)
  })

  it('Theme of the day fetches the top Rising buyable theme and keeps it for next time', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        updatedAt: 'now',
        narratives: [
          {
            id: 'ai',
            name: 'AI',
            heat: { label: 'HOT', score: 0.8, relativeStrength: 0.042 },
            basket: { tokens: [{ symbol: 'NOS' }, { symbol: 'GRASS' }, { symbol: 'IO' }, { symbol: 'AI16Z' }] },
          },
        ],
        watchlist: [],
      }),
    )
    const renderWidget = vi.fn()
    await widgetTaskHandler({ widgetAction: 'WIDGET_ADDED', widgetInfo: info(THEME_WIDGET), renderWidget })
    const last = renderWidget.mock.calls.at(-1)![0]
    expect(last.type).toBe(ThemeOfTheDayWidget)
    expect(last.props.data).toMatchObject({
      name: 'AI',
      line: 'Rising · 4 safe coins: NOS · GRASS · IO · AI16Z',
      vs: '+4.2% vs Solana this week',
    })
    expect((await readWidgetData(AsyncStorage)).theme?.name).toBe('AI')
  })

  it('offline: Theme of the day keeps the last theme; deleted widgets draw nothing', async () => {
    await writeWidgetData(AsyncStorage, { theme: { name: 'DePIN', line: 'x', vs: null, updatedAt: '' } })
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline')
    })
    const renderWidget = vi.fn()
    await widgetTaskHandler({ widgetAction: 'WIDGET_UPDATE', widgetInfo: info(THEME_WIDGET), renderWidget })
    expect(renderWidget).toHaveBeenCalledTimes(1)
    expect(renderWidget.mock.calls[0]![0].props.data.name).toBe('DePIN')
    const none = vi.fn()
    await widgetTaskHandler({ widgetAction: 'WIDGET_DELETED', widgetInfo: info(BASKETS_WIDGET), renderWidget: none })
    expect(none).not.toHaveBeenCalled()
  })
})
