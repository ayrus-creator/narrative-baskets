import { useQuery } from '@tanstack/react-query'
import { Linking, Pressable, StyleProp, Text, View, ViewStyle } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { fonts, palette } from '@/components/theme'
import { Card, Muted, SectionTitle, colors, styles } from '@/components/ui'
import { api, ThemeNews } from '@/lib/api'
import { timeAgo } from '@/lib/format'

/** The theme's news (cached on the server ~30 min per coin; 15 min on the phone). */
export function useThemeNews(categoryId: string, enabled = true) {
  return useQuery({
    queryKey: ['news', categoryId],
    queryFn: () => api.news(categoryId),
    enabled,
    staleTime: 15 * 60_000,
    retry: false,
  })
}

/** Shown only when there's something to show: no access, an error or no stories hides it entirely. */
const hasNews = (n: ThemeNews | undefined): n is ThemeNews => !!n?.available && n.items.length > 0

export const storiesLabel = (n: number) => `${n} ${n === 1 ? 'story' : 'stories'} this week`

/** "12 stories this week": supporting buzz on the theme's star (it never changes the heat score). */
export function NewsChip({ news, style }: { news: ThemeNews | undefined; style?: StyleProp<ViewStyle> }) {
  if (!news?.available || news.weekCount <= 0) return null
  return (
    <View
      testID="news-chip"
      pointerEvents="none"
      accessibilityLabel={`${storiesLabel(news.weekCount)} about this theme's coins`}
      style={[
        {
          alignSelf: 'center',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 999,
          backgroundColor: 'rgba(10,12,24,0.72)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.14)',
        },
        style,
      ]}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: palette.text2 }} />
      <Text style={{ color: palette.text2, fontFamily: fonts.bodySemi, fontSize: 12 }}>
        {storiesLabel(news.weekCount)}
      </Text>
    </View>
  )
}

/** "In the news": the latest headlines about the theme's coins; each opens the original article. */
export function InTheNews({ news }: { news: ThemeNews | undefined }) {
  if (!hasNews(news)) return null
  return (
    <>
      <SectionTitle>In the news</SectionTitle>
      <Card>
        {news.items.map((n, i) => (
          <Pressable
            key={n.url}
            onPress={() => void Linking.openURL(n.url).catch(() => undefined)}
            accessibilityRole="link"
            accessibilityLabel={`${n.title}, ${n.source}, ${timeAgo(n.postedAt)}. Opens in your browser.`}
            style={{
              gap: 4,
              paddingVertical: 10,
              borderTopWidth: i ? 1 : 0,
              borderTopColor: 'rgba(255,255,255,0.08)',
            }}
          >
            <Text style={[styles.body, { fontFamily: fonts.bodySemi }]} numberOfLines={3}>
              {n.title}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>
              {n.source} · {timeAgo(n.postedAt)} ›
            </Text>
          </Pressable>
        ))}
        <Muted>Headlines from CoinGecko News. Buzz only: it doesn’t change the heat.</Muted>
        <CoinGeckoAttribution />
      </Card>
    </>
  )
}
