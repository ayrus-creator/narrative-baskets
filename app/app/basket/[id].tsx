import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import {
  Banner,
  Bullets,
  Button,
  Card,
  Glow,
  LiveLoading,
  Muted,
  RiskPill,
  SectionTitle,
  Trend,
  colors,
  styles,
} from '@/components/ui'
import { BasketVsSolCard } from '@/components/charts'
import { ChromeCoin } from '@/components/chrome-coin'
import { OrbitSystem } from '@/components/orbit'
import { Stagger } from '@/components/motion'
import { DemoBanner } from '@/components/demo'
import { ErrorBox } from '@/components/error-box'
import { useDemoBook } from '@/components/guardian'
import { useMode } from '@/components/mode-provider'
import { ShareButton, trendText } from '@/components/share-card'
import { api, BasketToken } from '@/lib/api'
import { plainError } from '@/lib/errors'
import { costPct, pct, sellCost, timeAgo } from '@/lib/format'
import { useScrollPause } from '@/lib/scroll-activity'

export default function BasketScreen() {
  const scrollPause = useScrollPause()
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>()
  const q = useQuery({ queryKey: ['basket', id], queryFn: () => api.basket(id) })
  const { isDemo } = useMode()
  const { purchases } = useDemoBook()
  const owned = (purchases.data ?? []).some((p) => p.categoryId === id && !p.cashedOut)

  return (
    <>
      <Stack.Screen options={{ title: q.data?.category.name ?? name ?? 'Orbit' }} />
      <ScrollView
        {...scrollPause}
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <DemoBanner />
        {q.isPending ? (
          <LiveLoading failures={q.failureCount} />
        ) : q.isError ? (
          <ErrorBox error={plainError(q.error)} />
        ) : (
          <>
            <Card>
              <Glow opacity={0.5} style={{ left: 80, top: -60, right: -60, bottom: 40 }} />
              <OrbitSystem
                id={q.data.category.id}
                name={q.data.category.name}
                heat={q.data.heat.label}
                moons={q.data.tokens}
                height={180}
                max={10}
                turnMs={30_000}
                shine
              />
              <Text style={[styles.title, { fontSize: 28 }]}>{q.data.category.name}</Text>
              <Trend heat={q.data.heat} />
              {q.data.riskometer ? (
                <View style={styles.row}>
                  <RiskPill level={q.data.riskometer.level} />
                  <Muted>volatility {pct(q.data.riskometer.basketVolatility, 0)} a year</Muted>
                </View>
              ) : null}
              {q.data.riskometer ? <Bullets items={q.data.riskometer.reasons} color={colors.muted} /> : null}
              {q.data.exitCost ? (
                <Text style={styles.body}>
                  Cost to leave orbit now:{' '}
                  <Text style={{ fontWeight: '700' }}>{costPct(q.data.exitCost.basketExitCost)}</Text> (tested on $
                  {q.data.basketUsd}).
                </Text>
              ) : null}
              <Muted>Updated {timeAgo(q.data.updatedAt)}</Muted>
            </Card>

            {q.data.status === 'ok' ? (
              isDemo ? (
                <Button
                  title="Launch into orbit (demo USDC, devnet)"
                  onPress={() => router.push({ pathname: '/demo-buy/[id]', params: { id } })}
                />
              ) : (
                <Button
                  title="Launch into orbit"
                  onPress={() => router.push({ pathname: '/buy/[id]', params: { id } })}
                />
              )
            ) : (
              <Banner kind="warn">{q.data.message ?? 'This planet can’t hold an orbit right now.'}</Banner>
            )}
            {q.data.status === 'ok' ? (
              <ShareButton
                categoryId={id}
                title="Share this orbit"
                data={{
                  themeName: q.data.category.name,
                  coins: q.data.tokens.map((t) => t.symbol),
                  rejected: q.data.rejected.length,
                  trend: trendText(q.data),
                  bought: owned,
                }}
              />
            ) : null}

            {q.data.status === 'ok' ? <BasketVsSolCard categoryId={id} /> : null}

            <SectionTitle>Moons ({q.data.tokens.length})</SectionTitle>
            {q.data.tokens.length ? <Muted>Tap a moon for its price chart.</Muted> : null}
            {q.data.tokens.map((t, i) => (
              <Stagger key={t.coinId} index={i}>
                <TokenCard t={t} />
              </Stagger>
            ))}

            <SectionTitle>Couldn’t hold orbit ({q.data.rejected.length})</SectionTitle>
            {q.data.rejected.length ? (
              <Button
                title={`See why ${q.data.rejected.length} ${q.data.rejected.length === 1 ? 'coin' : 'coins'} couldn’t hold orbit ›`}
                variant="secondary"
                onPress={() => router.push({ pathname: '/rejected/[id]', params: { id } })}
              />
            ) : (
              <Muted>Every coin in this theme holds orbit.</Muted>
            )}
          </>
        )}
      </ScrollView>
    </>
  )
}

function TokenCard({ t }: { t: BasketToken }) {
  return (
    <Card
      onPress={() =>
        router.push({ pathname: '/coin/[id]', params: { id: t.coinId, mint: t.mint, symbol: t.symbol, name: t.name } })
      }
    >
      <View style={styles.between}>
        <View style={[styles.row, { flexShrink: 1, flexWrap: 'nowrap' }]}>
          <ChromeCoin symbol={t.symbol} image={t.image} size={40} />
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.h2}>{t.symbol}</Text>
            <Muted>{t.name}</Muted>
          </View>
        </View>
        <Text style={[styles.h2, { fontSize: 22, color: colors.text }]}>{pct(t.weight)} ›</Text>
      </View>
      <View style={styles.row}>
        <Muted>Cost to leave orbit now: {costPct(sellCost(t))}</Muted>
        {t.authority.label !== 'revoked' ? (
          <Muted>
            · {t.authority.label}
            {t.authority.via ? ` (${t.authority.via})` : ''}
          </Muted>
        ) : null}
      </View>
      <Bullets items={t.plain} color={colors.muted} />
    </Card>
  )
}
