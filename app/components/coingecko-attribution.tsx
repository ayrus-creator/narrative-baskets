import { Linking, Pressable, StyleProp, Text, View, ViewStyle } from 'react-native'
import { fonts } from '@/components/theme'
import { styles } from '@/components/ui'

export const COINGECKO_URL = 'https://www.coingecko.com'

const openCoinGecko = () => void Linking.openURL(COINGECKO_URL).catch(() => undefined)

/**
 * "Data provided by CoinGecko", as CoinGecko's attribution guide asks, on every screen that shows its data. Muted
 * text; the word CoinGecko is a link to coingecko.com with a 44 dp tap target.
 */
export function CoinGeckoAttribution({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View testID="coingecko-attribution" style={[{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }, style]}>
      <Text style={styles.muted}>Data provided by </Text>
      <Pressable
        onPress={openCoinGecko}
        accessibilityRole="link"
        accessibilityLabel="CoinGecko. Opens coingecko.com in your browser."
        style={({ pressed }) => ({ minHeight: 44, minWidth: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={[styles.muted, { fontFamily: fonts.bodySemi, textDecorationLine: 'underline' }]}>CoinGecko</Text>
      </Pressable>
    </View>
  )
}
