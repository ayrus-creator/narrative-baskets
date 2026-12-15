import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQuery } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { AndroidImportance, SchedulableTriggerInputTypes } from 'expo-notifications'
import { useEffect, useMemo } from 'react'
import { Platform } from 'react-native'
import { requestWidgetUpdate } from 'react-native-android-widget'
import { useDemoBook } from '@/components/guardian'
import { useSettings } from '@/components/settings-provider'
import { pct, signedPct, signedUsd, usd, vsSolana } from '@/lib/format'
import { api, Narrative } from '@/lib/api'
import type { GuardianWarning } from '@/lib/purchases'
import { bookSummary, BookSummary, changeMap, themeLine, themeMovers, themeOfTheDay, weeklyDigest } from '@/lib/summary'
import {
  BASKETS_WIDGET,
  BasketsWidgetData,
  THEME_WIDGET,
  ThemeWidgetData,
  writeWidgetData,
} from '@/widgets/widget-data'
import { MyBasketsWidget, ThemeOfTheDayWidget } from '@/widgets/widgets'

export const DIGEST_ID = 'weekly-digest'
/** Sunday 18:00, local time (expo-notifications weekday: 1 = Sunday). */
export const DIGEST_WHEN = { weekday: 1, hour: 18, minute: 0 }

/** The My baskets widget's lines, formatted now (currency, hidden amounts). */
export function basketsWidgetData(s: BookSummary, now = new Date()): BasketsWidgetData {
  const t = s.todayUsd
  return {
    value: usd(s.valueUsd),
    today: t == null ? null : `${signedUsd(t)}${s.todayPct != null ? ` (${signedPct(s.todayPct)})` : ''} today`,
    trend: t == null || Math.abs(t) < 0.005 ? 'flat' : t > 0 ? 'up' : 'down',
    caption: `${s.baskets} ${s.baskets === 1 ? 'orbit' : 'orbits'} · demo (devnet)`,
    updatedAt: now.toISOString(),
  }
}

const safely = (p: () => Promise<unknown>) => {
  // Not on Android (tests, web) or the widget module missing from an older build: nothing to update.
  if (Platform.OS !== 'android') return
  void p().catch(() => undefined)
}

/**
 * Mounted once (app/_layout): keeps the home-screen widgets and the weekly digest notification in step with
 * the demo book. Widgets get the latest numbers whenever they change; the digest (Sunday 18:00) is
 * rescheduled with this week's figures and guardian warnings each time the app has fresh data.
 */
export function BookSync() {
  const { on, purchases, check, prices, warnings } = useDemoBook()
  const { currency, hidden, rate, digest: digestOn } = useSettings()
  const narratives = useQuery({ queryKey: ['narratives'], queryFn: () => api.narratives(), staleTime: 5 * 60_000 })

  const summary = useMemo(
    () => (on && purchases.data ? bookSummary(purchases.data, prices, changeMap(check.data)) : null),
    [on, purchases.data, prices, check.data],
  )

  // My baskets widget. `currency`, `hidden` and `rate` re-run it when the display changes.
  useEffect(() => {
    if (!summary) return
    const baskets = basketsWidgetData(summary)
    safely(async () => {
      await writeWidgetData(AsyncStorage, { baskets })
      await requestWidgetUpdate({ widgetName: BASKETS_WIDGET, renderWidget: () => <MyBasketsWidget data={baskets} /> })
    })
  }, [summary, currency, hidden, rate])

  // Theme of the day widget.
  useEffect(() => {
    const r = narratives.data
    const n = r ? themeOfTheDay(r.narratives) : null
    if (!r || !n) return
    const theme: ThemeWidgetData = {
      name: n.name,
      line: themeLine(n),
      vs: vsSolana(n.heat.relativeStrength),
      updatedAt: r.updatedAt,
    }
    safely(async () => {
      await writeWidgetData(AsyncStorage, { theme })
      await requestWidgetUpdate({ widgetName: THEME_WIDGET, renderWidget: () => <ThemeOfTheDayWidget data={theme} /> })
    })
  }, [narratives.data])

  // Weekly digest: rescheduled with fresh figures once the guardian has checked the book; cancelled when off.
  useEffect(() => {
    if (!digestOn) {
      void scheduleDigest(null).catch(() => undefined)
      return
    }
    if (!summary || !check.data) return
    const digest = digestFor(summary, warnings, narratives.data?.narratives ?? [])
    // Only orbits held are worth asking for notification permission at launch; theme news alone isn't.
    void scheduleDigest(digest, { ask: summary.baskets > 0 }).catch(() => undefined)
  }, [digestOn, summary, warnings, check.data, narratives.data, currency, hidden, rate])

  return null
}

let channel: Promise<unknown> | null = null

/** This week's digest text, as the notification will say it (current currency and hidden amounts). */
export const digestFor = (summary: BookSummary, warnings: GuardianWarning[], narratives: Narrative[]) =>
  weeklyDigest(
    summary,
    warnings,
    usd,
    signedUsd,
    (f) => (f == null ? '' : signedPct(f) || pct(f)),
    themeMovers(narratives),
  )

/**
 * Replace the weekly digest (one scheduled notification, DIGEST_ID); none when there's nothing to say. `ask`:
 * request notification permission if it isn't granted (otherwise schedule only when already allowed).
 */
export async function scheduleDigest(digest: { title: string; body: string } | null, { ask = true } = {}) {
  if (!digest) {
    await Notifications.cancelScheduledNotificationAsync(DIGEST_ID)
    return
  }
  if (Platform.OS === 'android') {
    channel ??= Notifications.setNotificationChannelAsync('digest', {
      name: 'Weekly digest',
      importance: AndroidImportance.DEFAULT,
    })
    await channel
  }
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted && (!ask || (await Notifications.requestPermissionsAsync()).granted !== true)) return
  await Notifications.scheduleNotificationAsync({
    identifier: DIGEST_ID,
    content: { title: digest.title, body: digest.body },
    trigger: { type: SchedulableTriggerInputTypes.WEEKLY, channelId: 'digest', ...DIGEST_WHEN },
  })
}
