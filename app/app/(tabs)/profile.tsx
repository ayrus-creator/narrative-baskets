import { Linking, Platform, ScrollView, Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { requestPinWidget } from 'react-native-android-widget'
import { DIGEST_WHEN } from '@/components/book-sync'
import { IdentityBadge, useIdentity } from '@/components/identity'
import { ModeSwitch } from '@/components/demo'
import { TAB_CLEARANCE } from '@/components/tab-bar'
import { WalletButton } from '@/components/wallet-button'
import { useSettings } from '@/components/settings-provider'
import { Button, Card, Muted, SectionTitle, Segmented, styles } from '@/components/ui'
import { fonts, palette } from '@/components/theme'
import { useWallet } from '@/components/wallet-provider'
import { CURRENCIES, Currency } from '@/lib/money'
import { usd } from '@/lib/format'
import { BASKETS_WIDGET, THEME_WIDGET } from '@/widgets/widget-data'
import { useScrollPause } from '@/lib/scroll-activity'

const README_URL = 'https://github.com/ayrus-creator/narrative-baskets#readme'

const DAYS = ['', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Profile tab: wallet or demo account, Seeker identity, mode, currency, hide amounts, widgets, digest, about. */
export default function ProfileScreen() {
  const scrollPause = useScrollPause()
  const { currency, rate, hidden, setCurrency, toggleHidden } = useSettings()
  const identity = useIdentity()
  const { account, signedIn } = useWallet()

  const pin = (widgetName: string) => () => void requestPinWidget({ widgetName }).catch(() => false)

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView {...scrollPause} contentContainerStyle={[styles.content, { paddingBottom: TAB_CLEARANCE }]}>
        <Text style={[styles.title, { fontSize: 28 }]}>Profile</Text>
        <SectionTitle>{account ? (account.instant ? 'Demo account' : 'Wallet') : 'Account'}</SectionTitle>
        <Card>
          <IdentityBadge />
          <WalletButton />
          {account ? null : <Muted>Connect a wallet, or tap “Try it now” on Home for a demo account.</Muted>}
        </Card>
        <SectionTitle>Mode</SectionTitle>
        <ModeSwitch />
        <SectionTitle>Currency</SectionTitle>
        <Card>
          <Segmented
            options={(['usd', 'inr', 'eur'] as const).map((c) => ({
              value: c,
              label: `${c.toUpperCase()} ${CURRENCIES[c].symbol}`,
            }))}
            value={currency}
            onChange={(c: Currency) => setCurrency(c)}
          />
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
            <Switch
              value={hidden}
              onValueChange={toggleHidden}
              accessibilityLabel="Hide amounts"
              trackColor={{ false: 'rgba(255,255,255,0.12)', true: palette.crimson }}
              thumbColor={palette.text}
            />
          </View>
          <Muted>
            Shows **** instead of balances and values, here and on the widget. You can also tap your balance.
          </Muted>
        </Card>

        {Platform.OS === 'android' ? (
          <>
            <SectionTitle>Home-screen widgets</SectionTitle>
            <Card>
              <Muted>
                My baskets: your total value and today’s change. Theme of the day: the top Rising buyable theme. Tap
                either to open the app.
              </Muted>
              <Button title="Add “My orbits” widget" variant="secondary" onPress={pin(BASKETS_WIDGET)} />
              <Button title="Add “Planet of the day” widget" variant="secondary" onPress={pin(THEME_WIDGET)} />
              <Muted>Or long-press your home screen › Widgets › Orbit.</Muted>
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
            Seeker perk: wallets holding a Seeker Genesis Token get 25 demo USDC from the faucet instead of 10. Checked
            on Solana mainnet, also in Demo mode.
          </Muted>
        </Card>
        <SectionTitle>About</SectionTitle>
        <Card onPress={() => void Linking.openURL(README_URL)}>
          <Text style={styles.body}>
            Orbit puts your money around a Solana theme (the planet), keeping only coins that pass our safety checks
            (its moons). Market data from CoinGecko; swaps through Jupiter.
          </Text>
          <Text style={{ color: palette.crimsonInk, fontFamily: fonts.bodySemi }}>How it works (README) ›</Text>
        </Card>
      </ScrollView>
    </SafeAreaView>
  )
}
