import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import {
  Banner,
  Bullets,
  Button,
  Card,
  HeatPill,
  Loading,
  Muted,
  RiskPill,
  SectionTitle,
  colors,
  styles,
} from '@/components/ui'
import { DemoBanner } from '@/components/demo'
import { useMode } from '@/components/mode-provider'
import { api, BasketToken, RejectedToken } from '@/lib/api'
import { costPct, pct, rejectionReasons, sellCost, stageLabel, timeAgo } from '@/lib/format'

export default function BasketScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>()
  const q = useQuery({ queryKey: ['basket', id], queryFn: () => api.basket(id) })
  const { isDemo } = useMode()
  const [showRejected, setShowRejected] = useState(false)

  return (
    <>
      <Stack.Screen options={{ title: q.data?.category.name ?? name ?? 'Basket' }} />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <DemoBanner />
        {q.isPending ? (
          <Loading text="Loading factsheet…" />
        ) : q.isError ? (
          <Banner kind="danger">{q.error.message}</Banner>
        ) : (
          <>
            <Card>
              <View style={styles.between}>
                <Text style={styles.h2}>{q.data.category.name}</Text>
                <HeatPill label={q.data.heat.label} />
              </View>
              {q.data.riskometer ? (
                <View style={styles.row}>
                  <RiskPill level={q.data.riskometer.level} />
                  <Muted>volatility {pct(q.data.riskometer.basketVolatility, 0)} a year</Muted>
                </View>
              ) : null}
              {q.data.riskometer ? <Bullets items={q.data.riskometer.reasons} color={colors.muted} /> : null}
              {q.data.exitCost ? (
                <Text style={styles.body}>
                  Selling the whole basket now costs{' '}
                  <Text style={{ fontWeight: '700' }}>{costPct(q.data.exitCost.basketExitCost)}</Text> (tested on $
                  {q.data.basketUsd}).
                </Text>
              ) : null}
              <Muted>Updated {timeAgo(q.data.updatedAt)}</Muted>
            </Card>

            {q.data.status === 'ok' ? (
              isDemo ? (
                <Button
                  title="Buy with demo USDC (devnet)"
                  onPress={() => router.push({ pathname: '/demo-buy/[id]', params: { id } })}
                />
              ) : (
                <Button
                  title="Buy this basket"
                  onPress={() => router.push({ pathname: '/buy/[id]', params: { id } })}
                />
              )
            ) : (
              <Banner kind="warn">{q.data.message ?? 'No safe basket right now.'}</Banner>
            )}

            <SectionTitle>Coins ({q.data.tokens.length})</SectionTitle>
            {q.data.tokens.map((t) => (
              <TokenCard key={t.coinId} t={t} />
            ))}

            <Pressable onPress={() => setShowRejected((v) => !v)} accessibilityRole="button">
              <SectionTitle
                right={
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>{showRejected ? 'Hide' : 'Show'}</Text>
                }
              >
                Rejected coins ({q.data.rejected.length})
              </SectionTitle>
            </Pressable>
            {showRejected ? q.data.rejected.map((r) => <RejectedCard key={r.coinId} r={r} />) : null}
          </>
        )}
      </ScrollView>
    </>
  )
}

function TokenCard({ t }: { t: BasketToken }) {
  return (
    <Card>
      <View style={styles.between}>
        <Text style={styles.h2}>
          {t.symbol} <Text style={styles.muted}>{t.name}</Text>
        </Text>
        <Text style={[styles.h2, { color: colors.primary }]}>{pct(t.weight)}</Text>
      </View>
      <View style={styles.row}>
        <Muted>Sell cost now: {costPct(sellCost(t))}</Muted>
        {t.authority.label !== 'revoked' ? (
          <Muted>
            · {t.authority.label}
            {t.authority.via ? ` (${t.authority.via})` : ''}
          </Muted>
        ) : null}
      </View>
      <Bullets items={t.plain} />
    </Card>
  )
}

function RejectedCard({ r }: { r: RejectedToken }) {
  return (
    <Card>
      <View style={styles.between}>
        <Text style={styles.h2}>{r.symbol}</Text>
        <Muted>{stageLabel[r.stage]}</Muted>
      </View>
      <Bullets items={rejectionReasons(r)} />
    </Card>
  )
}
