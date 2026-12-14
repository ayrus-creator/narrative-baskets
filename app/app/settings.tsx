import { Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native'
import { requestPinWidget } from 'react-native-android-widget'
import { DIGEST_WHEN } from '@/components/book-sync'
import { useIdentity } from '@/components/identity'
import { useSettings } from '@/components/settings-provider'
import { Button, Card, Muted, SectionTitle, colors, styles } from '@/components/ui'
import { useWallet } from '@/components/wallet-provider'
import { CURRENCIES, Currency } from '@/lib/money'
import { usd } from '@/lib/format'
import { BASKETS_WIDGET, THEME_WIDGET } from '@/widgets/widget-data'

const DAYS = ['', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Currency, hide amounts, home-screen widgets, weekly digest, Seeker identity. */
export default function SettingsScreen() {
  const { currency, rate, hidden, setCurrency, toggleHidden } = useSettings()
  const identity = useIdentity()
  const { account, signedIn } = useWallet()

  const option = (c: Currency) => {
    const on = currency === c
    return (
      <Pressable
        key={c}
        onPress={() => setCurrency(c)}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        style={{
          flex: 1,
          paddingVertical: 10,
          alignItems: 'center',
          borderRadius: 8,
          backgroundColor: on ? colors.primary : 'transparent',
        }}
      >
        <Text style={{ color: on ? '#fff' : colors.primary, fontWeight: '700' }}>
          {c.toUpperCase()} {CURRENCIES[c].symbol}
        </Text>
      </Pressable>
    )
  }

  const pin = (widgetName: string) => () => void requestPinWidget({ widgetName }).catch(() => false)

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <SectionTitle>Currency</SectionTitle>
      <Card>
        <View
          accessibilityRole="radiogroup"
          style={{
            flexDirection: 'row',
            gap: 4,
            padding: 4,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.primary,
          }}
        >
          {(['usd', 'inr', 'eur'] as const).map(option)}
        </View>
        <Muted>
          {currency === 'usd'
            ? 'Values show in US dollars.'
            : rate == null
              ? `Loading the ${CURRENCIES[currency].name} rate… values show in US dollars until then.`
              : `1 USD = ${rate.toFixed(currency === 'inr' ? 2 : 4)} ${currency.toUpperCase()}, from CoinGecko's exchange rates. Example: $10 = ${usd(10)}.`}
        </Muted>
        <Muted>Coin amounts and demo USDC stay as they are; only values are converted.</Muted>
      </Card>

      <SectionTitle>Privacy</SectionTitle>
      <Card>
        <View style={styles.between}>
          <Text style={styles.body}>Hide amounts</Text>
          <Switch value={hidden} onValueChange={toggleHidden} accessibilityLabel="Hide amounts" />
        </View>
        <Muted>Shows **** instead of balances and values, here and on the widget. You can also tap your balance.</Muted>
      </Card>

      {Platform.OS === 'android' ? (
        <>
          <SectionTitle>Home-screen widgets</SectionTitle>
          <Card>
            <Muted>
              My baskets: your total value and today’s change. Theme of the day: the top Rising buyable theme. Tap
              either to open the app.
            </Muted>
            <Button title="Add “My baskets” widget" variant="secondary" onPress={pin(BASKETS_WIDGET)} />
            <Button title="Add “Theme of the day” widget" variant="secondary" onPress={pin(THEME_WIDGET)} />
            <Muted>Or long-press your home screen › Widgets › Narrative Baskets.</Muted>
          </Card>
        </>
      ) : null}

      <SectionTitle>Weekly digest</SectionTitle>
      <Card>
        <Muted>
          Every {DAYS[DIGEST_WHEN.weekday]} at {DIGEST_WHEN.hour}:00: how your baskets did this week, and any guardian
          warnings. A local notification from this phone; turn it off in Android’s notification settings (“Weekly
          digest”).
        </Muted>
      </Card>

      <SectionTitle>Seeker</SectionTitle>
      <Card>
        {!account || account.instant ? (
          <Muted>Connect a wallet to check for a Seeker Genesis Token and a .skr name.</Muted>
        ) : (
          <>
            <Text style={styles.body}>
              {identity?.seeker ? '◆ Seeker Genesis Token found' : 'No Seeker Genesis Token in this wallet'}
            </Text>
            <Text style={styles.body}>{identity?.skrName ? `.skr name: ${identity.skrName}` : 'No .skr name'}</Text>
            <Text style={styles.body}>
              {signedIn ? '✓ Signed in with Solana' : 'Not signed in with Solana (the wallet connected without it)'}
            </Text>
          </>
        )}
        <Muted>
          Seeker perk: wallets holding a Seeker Genesis Token get 25 demo USDC from the faucet instead of 10. Checked on
          Solana mainnet, also in Demo mode.
        </Muted>
      </Card>
    </ScrollView>
  )
}
