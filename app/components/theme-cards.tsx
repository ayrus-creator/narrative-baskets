import { router } from 'expo-router'
import { memo } from 'react'
import { Text, View } from 'react-native'
import { BasketSparkline, SparkLine } from '@/components/charts'
import { moonCount } from '@/components/celebrate'
import { OrbitSystem } from '@/components/orbit'
import { fonts } from '@/components/theme'
import { Bullets, Card, Label, Muted, RiskPill, Trend, colors, heatTone, styles } from '@/components/ui'
import { useRowActive } from '@/components/theme-list'
import { isLowEnd } from '@/lib/device'
import { prefetchTheme } from '@/lib/theme-cache'
import type { Narrative, StayingPower } from '@/lib/api'
import { costPct } from '@/lib/format'

/** Low-end phones: no turning surface texture on list cards, at most 5 moons. */
const LITE = isLowEnd()
/** The card's system: the planet is the hero (about 42% of the card width). */
export const CARD_ORBIT_H = 200
/** Coins on list cards are drawn bigger so their metal and logos read. */
export const CARD_COIN_SCALE = 1.4
export const FORMING_ORBIT_H = 170

/**
 * A buyable theme (Home, Explore): its planet with the coins orbiting it (only while the card is on screen; the
 * list's scrolling freezes it too). Memoized: list rows re-render only when their theme does.
 */
export const ThemeCard = memo(function ThemeCard({ n, rowKey }: { n: Narrative; rowKey?: string }) {
  const coins = n.basket?.tokens ?? []
  const active = useRowActive(rowKey)
  return (
    <Card
      accent={heatTone[n.heat.label]}
      onPressIn={() => prefetchTheme(n.id)}
      onPress={() => router.push({ pathname: '/basket/[id]', params: { id: n.id, name: n.name } })}
    >
      <Text style={[styles.h2, { flexShrink: 1 }]}>{n.name}</Text>
      <OrbitSystem
        id={n.id}
        name={n.name}
        heat={n.heat.label}
        temperature={n.heat.temperature}
        moons={coins}
        height={CARD_ORBIT_H}
        max={LITE ? 5 : 6}
        turnMs={40_000}
        coinScale={CARD_COIN_SCALE}
        paused={!active}
        detail={!LITE}
      />
      <Trend heat={n.heat} />
      {n.spark ? <SparkLine spark={n.spark} /> : <BasketSparkline categoryId={n.id} />}
      <View style={styles.row}>
        <Label>{moonCount(coins.length)}</Label>
        {n.small ? <Label testID="small-orbit">Small orbit</Label> : null}
        {n.staying ? <StayingChip staying={n.staying} /> : null}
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
  const active = useRowActive(rowKey)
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
          temperature={n.heat.temperature}
          moons={passing.map((symbol) => ({ symbol }))}
          height={FORMING_ORBIT_H}
          max={2}
          turnMs={40_000}
          coinScale={CARD_COIN_SCALE}
          paused={!active}
          detail={!LITE}
        />
      ) : null}
      <Trend heat={n.heat} />
      {n.staying ? <StayingChip staying={n.staying} /> : null}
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

export const STAYING_NOTE = 'Based on size and past swings, not a promise.'

/** How long a theme's runs usually last: a small text chip (never part of the body's look). */
export function StayingChip({ staying }: { staying: StayingPower }) {
  return (
    <Text
      testID="staying-chip"
      style={{
        alignSelf: 'flex-start',
        color: colors.muted,
        fontFamily: fonts.bodySemi,
        fontSize: 12,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.16)',
        overflow: 'hidden',
      }}
    >
      {staying.label}
    </Text>
  )
}
