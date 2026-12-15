import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { PriceChartCard } from '@/components/charts'
import { ChromeCoin } from '@/components/chrome-coin'
import { SpinningCoin } from '@/components/skia-coin'
import { CountUp, Stagger } from '@/components/motion'
import { fonts, palette } from '@/components/theme'
import { ErrorBox } from '@/components/error-box'
import { useSettings } from '@/components/settings-provider'
import {
  Banner,
  Button,
  Card,
  Glow,
  Label,
  LiveLoading,
  Muted,
  PnL,
  SectionTitle,
  colors,
  styles,
} from '@/components/ui'
import { api, CoinCheck } from '@/lib/api'
import { compactMoney, price } from '@/lib/chart-math'
import { plainError } from '@/lib/errors'
import { timeAgo, verdictTitle } from '@/lib/format'
import { useScrollPause } from '@/lib/scroll-activity'

/** Instead of the orbit verdict, for a coin with no Solana mint. */
export const NOT_ON_SOLANA = 'Not on Solana, so it can’t join an orbit. Price and chart only.'

/**
 * Any CoinGecko coin, on any chain: price and changes, market value and volume, its price chart, and, for coins
 * with a Solana mint, the orbit safety verdict (every gate run on this coin, with plain reasons) and the buyable
 * themes that hold it. Opened from search or a basket factsheet.
 */
export default function CoinScreen() {
  useSettings() // prices follow the display currency
  const p = useLocalSearchParams<{ id: string; mint?: string; symbol?: string; name?: string }>()
  const qc = useQueryClient()
  const scroll = useScrollPause()
  const q = useQuery({ queryKey: ['coin', p.id], queryFn: () => api.coin(p.id) })
  const symbol = q.data?.symbol ?? p.symbol
  const refresh = () => {
    void q.refetch()
    void qc.invalidateQueries({ queryKey: ['price-chart', p.id] })
  }

  return (
    <>
      <Stack.Screen options={{ title: symbol ?? 'Coin' }} />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={refresh} />}
        {...scroll}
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

        <PriceChartCard id={p.id} />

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
        ) : !q.data.onSolana ? (
          <Banner kind="info">{NOT_ON_SOLANA}</Banner>
        ) : (
          <Banner kind="info">{q.data.message ?? 'This coin can’t be checked.'}</Banner>
        )}
      </ScrollView>
    </>
  )
}

function PriceCard({ c }: { c: CoinCheck }) {
  return (
    <View style={{ alignItems: 'center', gap: 8, paddingVertical: 14 }}>
      <Glow opacity={0.7} style={{ left: -40, right: -40, top: -20, bottom: -10 }} />
      <SpinningCoin symbol={c.symbol} image={c.image} size={84} />
      <Text style={styles.h2}>
        {c.symbol} <Text style={styles.muted}>{c.name}</Text>
      </Text>
      {c.priceUsd != null ? (
        <CountUp value={c.priceUsd} format={price} style={styles.bigNumber} />
      ) : (
        <Text style={styles.bigNumber}>{price(null)}</Text>
      )}
      <View style={[styles.row, { justifyContent: 'center', gap: 14 }]}>
        <Change label="24h" v={c.change.h24} />
        <Change label="7d" v={c.change.d7} />
        <Change label="30d" v={c.change.d30} />
      </View>
      <View style={[styles.row, { justifyContent: 'center', gap: 16 }]}>
        <Muted>Market value {compactMoney(c.marketCapUsd)}</Muted>
        <Muted>Traded in 24h {compactMoney(c.volume24hUsd)}</Muted>
      </View>
    </View>
  )
}

const Change = ({ label, v }: { label: string; v: number | null }) => (
  <View style={styles.row}>
    <Label>{label}</Label>
    <PnL pct={v} />
  </View>
)

const MARK = { pass: '✓', fail: '✗', skipped: '–' } as const
const MARK_COLOR = { pass: palette.text, fail: colors.danger, skipped: colors.muted } as const

/** Basket-safe: chrome-white with a crimson glow. Not basket-safe: crimson. (Green is kept for gains.) */
function VerdictCard({ v }: { v: NonNullable<CoinCheck['verdict']> }) {
  const fg = v.basketSafe ? palette.text : colors.danger
  return (
    <View
      style={[
        styles.card,
        { borderColor: v.basketSafe ? 'rgba(255,255,255,0.22)' : 'rgba(255,107,129,0.45)', borderWidth: 1.5 },
      ]}
      accessibilityLabel={`${verdictTitle(v.basketSafe)}. ${v.summary}`}
    >
      <View
        style={{
          borderRadius: 16,
          padding: 16,
          gap: 6,
          overflow: 'hidden',
          backgroundColor: v.basketSafe ? 'rgba(255,255,255,0.04)' : colors.dangerBg,
        }}
      >
        <Glow opacity={v.basketSafe ? 0.6 : 0.8} style={{ left: -40, right: 60, top: -40, bottom: -40 }} />
        <Label>Our verdict</Label>
        <Text style={{ color: fg, fontSize: 28, fontFamily: fonts.display, letterSpacing: -0.6 }}>
          {verdictTitle(v.basketSafe)} {v.basketSafe ? '✓' : '✗'}
        </Text>
        <Text style={{ color: fg, fontFamily: fonts.bodySemi }}>{v.summary}</Text>
      </View>
      {v.checks.map((c, i) => (
        <Stagger key={c.id} index={i} style={{ flexDirection: 'row', gap: 10 }}>
          <Text style={{ color: MARK_COLOR[c.status], fontFamily: fonts.bodyBold, width: 16 }}>{MARK[c.status]}</Text>
          <Text
            style={[
              styles.bullet,
              {
                flex: 1,
                color: c.status === 'skipped' ? palette.text2 : palette.text,
              },
            ]}
          >
            {c.plain}
          </Text>
        </Stagger>
      ))}
      <Muted>The same checks every moon passes. Selling was tested with a ${v.exitTestUsd} quote.</Muted>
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
            ? 'Not a moon of any planet right now. An orbit also needs 30 days of price history and at least 4 safe coins in the theme.'
            : 'Not in any orbit.'}
        </Muted>
      ) : (
        c.themes.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => router.push({ pathname: '/basket/[id]', params: { id: t.id, name: t.name } })}
            accessibilityRole="link"
          >
            <Text style={{ color: colors.primary, fontFamily: fonts.display, fontSize: 17, paddingVertical: 10 }}>
              {t.name} orbit ›
            </Text>
          </Pressable>
        ))
      )}
    </>
  )
}
