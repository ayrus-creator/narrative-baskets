import { FlexWidget, TextWidget } from 'react-native-android-widget'
import type { BasketsWidgetData, ThemeWidgetData } from '@/widgets/widget-data'

/** Android home-screen widgets (react-native-android-widget). Tapping either opens the app. */

const C = {
  bg: '#ffffff',
  text: '#111418',
  muted: '#5b6470',
  primary: '#4b3fd8',
  up: '#1b6b30',
  down: '#b3261e',
} as const

function Frame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={label}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: C.bg,
        borderRadius: 16,
        padding: 14,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      {children}
    </FlexWidget>
  )
}

export function MyBasketsWidget({ data }: { data: BasketsWidgetData | null | undefined }) {
  return (
    <Frame label="My baskets: open Narrative Baskets">
      <TextWidget text="My baskets" style={{ fontSize: 13, color: C.primary, fontWeight: '700' }} />
      {data ? (
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={data.value} style={{ fontSize: 26, color: C.text, fontWeight: '700' }} />
          <TextWidget
            text={data.today ?? 'Today: no change data yet'}
            style={{
              fontSize: 13,
              fontWeight: '600',
              color: data.trend === 'up' ? C.up : data.trend === 'down' ? C.down : C.muted,
            }}
          />
        </FlexWidget>
      ) : (
        <TextWidget text="Open the app to buy your first basket" style={{ fontSize: 14, color: C.text }} />
      )}
      <TextWidget text={data?.caption ?? 'Narrative Baskets'} style={{ fontSize: 11, color: C.muted }} />
    </Frame>
  )
}

export function ThemeOfTheDayWidget({ data }: { data: ThemeWidgetData | null | undefined }) {
  return (
    <Frame label="Theme of the day: open Narrative Baskets">
      <TextWidget text="Theme of the day" style={{ fontSize: 13, color: C.primary, fontWeight: '700' }} />
      {data ? (
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={data.name} style={{ fontSize: 22, color: C.text, fontWeight: '700' }} maxLines={1} />
          <TextWidget text={data.line} style={{ fontSize: 12, color: C.text }} maxLines={2} />
          {data.vs ? <TextWidget text={data.vs} style={{ fontSize: 12, color: C.up, fontWeight: '600' }} /> : null}
        </FlexWidget>
      ) : (
        <TextWidget text="Open the app to load today's themes" style={{ fontSize: 14, color: C.text }} />
      )}
      <TextWidget text="Safety-checked Solana baskets" style={{ fontSize: 11, color: C.muted }} />
    </Frame>
  )
}
