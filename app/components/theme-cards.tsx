import { router } from 'expo-router'
import { memo } from 'react'
import { Text, View } from 'react-native'
import { BasketSparkline } from '@/components/charts'
import { moonCount } from '@/components/celebrate'
import { OrbitSystem } from '@/components/orbit'
import { fonts } from '@/components/theme'
import { Bullets, Card, Label, Muted, RiskPill, Trend, colors, heatTone, styles } from '@/components/ui'
import { useRowVisible } from '@/components/theme-list'
import { Narrative } from '@/lib/api'
import { costPct } from '@/lib/format'

/**
 * A buyable theme (Home, Explore): its planet with the coins orbiting it (only while the card is on screen; the
 * list's scrolling freezes it too). Memoized: list rows re-render only when their theme does.
 */
export const ThemeCard = memo(function ThemeCard({ n, rowKey }: { n: Narrative; rowKey?: string }) {
  const coins = n.basket?.tokens ?? []
  const visible = useRowVisible(rowKey)
  return (
    <Card
      accent={heatTone[n.heat.label]}
      onPress={() => router.push({ pathname: '/basket/[id]', params: { id: n.id, name: n.name } })}
    >
      <Text style={[styles.h2, { flexShrink: 1 }]}>{n.name}</Text>
      <OrbitSystem
        id={n.id}
        name={n.name}
        heat={n.heat.label}
        moons={coins}
        height={118}
        max={6}
        turnMs={40_000}
        paused={!visible}
      />
      <Trend heat={n.heat} />
      <BasketSparkline categoryId={n.id} />
      <View style={styles.row}>
        <Label>{moonCount(coins.length)}</Label>
        {n.small ? <Label testID="small-orbit">Small orbit</Label> : null}
        {n.riskometer ? <RiskPill level={n.riskometer.level} /> : null}
        {n.basketExitCost != null ? <Muted>Cost to leave orbit now: {costPct(n.basketExitCost)}</Muted> : null}
      </View>
      <Muted>{coins.map((c) => c.symbol).join(' · ')}</Muted>
    </Card>
  )
})

/**
 * A Forming planet (1–2 safe coins so far): viewable, not buyable. Its safe coins orbit the planet; the card says
 * plainly why it can't be launched yet.
 */
export const WatchCard = memo(function WatchCard({ n, rowKey }: { n: Narrative; rowKey?: string }) {
  const passing = n.passingTokens ?? []
  const count = passing.length || n.gates.passed
  const visible = useRowVisible(rowKey)
  return (
    <Card
      accent={heatTone.COOLING}
      onPress={() => router.push({ pathname: '/watchlist/[id]', params: { id: n.id, name: n.name } })}
    >
      <View style={styles.between}>
        <Text style={[styles.h2, { flexShrink: 1 }]}>{n.name}</Text>
        <Label testID="forming">Forming</Label>
      </View>
      {passing.length ? (
        <OrbitSystem
          id={n.id}
          name={n.name}
          heat={n.heat.label}
          moons={passing.map((symbol) => ({ symbol }))}
          height={100}
          max={2}
          turnMs={40_000}
          paused={!visible}
        />
      ) : null}
      <Trend heat={n.heat} />
      <Text style={styles.body}>
        {count} safe {count === 1 ? 'coin' : 'coins'} so far{passing.length ? ` (${passing.join(', ')})` : ''}; an orbit
        needs {n.needed ?? 3}. Not open for launch yet.
      </Text>
      <Label>Why the others don’t</Label>
      <Bullets items={n.gates.topFailureReasons.map((r) => r.plain)} color={colors.muted} />
      <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>See every coin ›</Text>
    </Card>
  )
})
