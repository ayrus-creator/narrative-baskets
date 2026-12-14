import { Stack, useLocalSearchParams } from 'expo-router'
import { ScrollView, Text } from 'react-native'
import { CoinChartCard } from '@/components/charts'
import { Card, Muted, styles } from '@/components/ui'

/** A coin: its price chart (from a basket factsheet: id = CoinGecko id, mint, symbol, name). */
export default function CoinScreen() {
  const { mint, symbol, name } = useLocalSearchParams<{ id: string; mint?: string; symbol?: string; name?: string }>()
  return (
    <>
      <Stack.Screen options={{ title: symbol ?? 'Coin' }} />
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Card>
          <Text style={styles.h2}>
            {symbol} {name ? <Text style={styles.muted}>{name}</Text> : null}
          </Text>
        </Card>
        {mint ? <CoinChartCard mint={mint} /> : <Muted>There’s no Solana price chart for this coin.</Muted>}
      </ScrollView>
    </>
  )
}
