import { router } from 'expo-router'
import { memo } from 'react'
import { Text, View } from 'react-native'
import { BasketSparkline } from '@/components/charts'
import { moonCount } from '@/components/celebrate'
import { OrbitSystem } from '@/components/orbit'
import { fonts } from '@/components/theme'
import { Bullets, Card, Label, Muted, RiskPill, Trend, colors, heatTone, styles } from '@/components/ui'
import { Narrative } from '@/lib/api'
import { costPct } from '@/lib/format'

/** A buyable theme (Home, Explore) and a watchlist theme. Memoized: list rows re-render only when their theme does. */
export const ThemeCard = memo(function ThemeCard({ n }: { n: Narrative }) {
  const coins = n.basket?.tokens ?? []
  return (
    <Card
      accent={heatTone[n.heat.label]}
      onPress={() => router.push({ pathname: '/basket/[id]', params: { id: n.id, name: n.name } })}
    >
      <Text style={[styles.h2, { flexShrink: 1 }]}>{n.name}</Text>
      <OrbitSystem id={n.id} name={n.name} heat={n.heat.label} moons={coins} height={118} max={6} turnMs={40_000} />
      <Trend heat={n.heat} />
      <BasketSparkline categoryId={n.id} />
      <View style={styles.row}>
        <Label>{moonCount(coins.length)}</Label>
        {n.riskometer ? <RiskPill level={n.riskometer.level} /> : null}
        {n.basketExitCost != null ? <Muted>Cost to leave orbit now: {costPct(n.basketExitCost)}</Muted> : null}
      </View>
      <Muted>{coins.map((c) => c.symbol).join(' · ')}</Muted>
    </Card>
  )
})

export const WatchCard = memo(function WatchCard({ n }: { n: Narrative }) {
  const passing = n.passingTokens?.length ?? n.gates.passed
  return (
    <Card
      accent={heatTone.COOLING}
      onPress={() => router.push({ pathname: '/watchlist/[id]', params: { id: n.id, name: n.name } })}
    >
      <Text style={styles.h2}>{n.name}</Text>
      <Trend heat={n.heat} />
      <Text style={styles.body}>
        Can’t hold an orbit yet: needs {n.needed ?? 4} moons, has {passing}
        {n.passingTokens?.length ? ` (${n.passingTokens.join(', ')})` : ''}
      </Text>
      <Label>Why the others don’t</Label>
      <Bullets items={n.gates.topFailureReasons.map((r) => r.plain)} color={colors.muted} />
      <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>See every coin ›</Text>
    </Card>
  )
})
