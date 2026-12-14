import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { CoinChartCard } from '@/components/charts'
import { ErrorBox } from '@/components/error-box'
import { useSettings } from '@/components/settings-provider'
import { Banner, Button, Card, LiveLoading, Muted, PnL, SectionTitle, colors, styles } from '@/components/ui'
import { api, CoinCheck } from '@/lib/api'
import { compactMoney, price } from '@/lib/chart-math'
import { plainError } from '@/lib/errors'
import { timeAgo } from '@/lib/format'

/**
 * A coin: price and changes, its candlestick chart, and the basket safety verdict (every gate run on this coin,
 * with plain reasons) and the buyable themes that hold it. Opened from search or a basket factsheet.
 */
export default function CoinScreen() {
  useSettings() // prices follow the display currency
  const p = useLocalSearchParams<{ id: string; mint?: string; symbol?: string; name?: string }>()
  const q = useQuery({ queryKey: ['coin', p.id], queryFn: () => api.coin(p.id) })
  const mint = q.data?.mint ?? p.mint ?? null
  const symbol = q.data?.symbol ?? p.symbol

  return (
    <>
      <Stack.Screen options={{ title: symbol ?? 'Coin' }} />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        {q.data ? (
          <PriceCard c={q.data} />
        ) : (
          <Card>
            <Text style={styles.h2}>
              {p.symbol ?? p.id} {p.name ? <Text style={styles.muted}>{p.name}</Text> : null}
            </Text>
          </Card>
        )}

        {mint ? (
          <CoinChartCard mint={mint} />
        ) : q.isPending ? null : (
          <Muted>There’s no Solana price chart for this coin.</Muted>
        )}

        {q.isPending ? (
          <LiveLoading failures={q.failureCount} text="Running the safety checks on this coin…" />
        ) : q.isError ? (
          <ErrorBox error={plainError(q.error)}>
            <Button title="Try again" variant="secondary" onPress={() => void q.refetch()} />
          </ErrorBox>
        ) : q.data.verdict ? (
          <>
            <VerdictCard v={q.data.verdict} />
            <FoundIn c={q.data} />
            <Muted>Checked {timeAgo(q.data.checkedAt)} with live CoinGecko, on-chain and Jupiter data.</Muted>
          </>
        ) : (
          <Banner kind="info">{q.data.message ?? 'This coin can’t be checked.'}</Banner>
        )}
      </ScrollView>
    </>
  )
}

function PriceCard({ c }: { c: CoinCheck }) {
  return (
    <Card>
      <View style={[styles.row, { flexWrap: 'nowrap' }]}>
        {c.image ? (
          <Image
            source={{ uri: c.image }}
            style={{ width: 36, height: 36, borderRadius: 18 }}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <Text style={[styles.h2, { flexShrink: 1 }]}>
          {c.symbol} <Text style={styles.muted}>{c.name}</Text>
        </Text>
      </View>
      <Text style={styles.title}>{price(c.priceUsd)}</Text>
      <View style={styles.row}>
        <Change label="24h" v={c.change.h24} />
        <Change label="7d" v={c.change.d7} />
        <Change label="30d" v={c.change.d30} />
      </View>
      <View style={styles.between}>
        <Muted>Market value {compactMoney(c.marketCapUsd)}</Muted>
        <Muted>Traded in 24h {compactMoney(c.volume24hUsd)}</Muted>
      </View>
    </Card>
  )
}

const Change = ({ label, v }: { label: string; v: number | null }) => (
  <View style={styles.row}>
    <Muted>{label}</Muted>
    <PnL pct={v} />
  </View>
)

const MARK = { pass: '✓', fail: '✗', skipped: '–' } as const
const MARK_COLOR = { pass: colors.success, fail: colors.danger, skipped: colors.muted } as const

function VerdictCard({ v }: { v: NonNullable<CoinCheck['verdict']> }) {
  const fg = v.basketSafe ? colors.success : colors.danger
  const bg = v.basketSafe ? colors.successBg : colors.dangerBg
  return (
    <View style={[styles.card, { borderColor: fg, borderWidth: 2 }]} accessibilityLabel={`${v.title}. ${v.summary}`}>
      <View style={{ backgroundColor: bg, borderRadius: 10, padding: 14, gap: 4 }}>
        <Text style={{ color: fg, fontSize: 24, fontWeight: '800' }}>
          {v.title} {v.basketSafe ? '✓' : '✗'}
        </Text>
        <Text style={{ color: fg, fontWeight: '600' }}>{v.summary}</Text>
      </View>
      {v.checks.map((c) => (
        <View key={c.id} style={{ flexDirection: 'row', gap: 8 }}>
          <Text style={{ color: MARK_COLOR[c.status], fontWeight: '800', width: 16 }}>{MARK[c.status]}</Text>
          <Text style={[styles.bullet, { flex: 1 }]}>{c.plain}</Text>
        </View>
      ))}
      <Muted>The same checks every basket coin passes. Selling was tested with a ${v.exitTestUsd} quote.</Muted>
    </View>
  )
}

function FoundIn({ c }: { c: CoinCheck }) {
  return (
    <>
      <SectionTitle>Found in</SectionTitle>
      {c.themes.length === 0 ? (
        <Muted>
          {c.verdict?.basketSafe
            ? 'Not in a basket right now. A basket also needs 30 days of price history and at least 4 safe coins in the theme.'
            : 'Not in any basket.'}
        </Muted>
      ) : (
        c.themes.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => router.push({ pathname: '/basket/[id]', params: { id: t.id, name: t.name } })}
            accessibilityRole="link"
          >
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 16 }}>{t.name} basket ›</Text>
          </Pressable>
        ))
      )}
    </>
  )
}
