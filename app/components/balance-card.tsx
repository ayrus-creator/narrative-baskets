import { Pressable, Text, View } from 'react-native'
import { useDemoBook } from '@/components/guardian'
import { CoinRing3D } from '@/components/coin-ring'
import { CountUp } from '@/components/motion'
import { useSettings } from '@/components/settings-provider'
import { fonts, palette } from '@/components/theme'
import { Label, PnL, colors, styles } from '@/components/ui'
import { usd } from '@/lib/format'
import { secret } from '@/lib/money'
import { untracked, valuePurchase } from '@/lib/purchases'

/**
 * The glowing "Your money" hero: everything (demo USDC + baskets) as one big number, the split under it, and the
 * baskets' profit or loss. Tap the number to hide amounts; on Home, "My baskets ›" opens My baskets.
 * Renders nothing outside Demo mode or without a wallet.
 */
const HERO_H = 260
/** Keeps the number legible over the coins (a text shadow, not a view blur). */
const HERO_SHADOW = {
  textShadowColor: 'rgba(0,0,0,0.9)',
  textShadowOffset: { width: 0, height: 2 },
  textShadowRadius: 14,
}

export function BalanceCard({ onPress }: { onPress?: () => void }) {
  const { on, purchases, portfolio, prices } = useDemoBook()
  const { hidden, toggleHidden } = useSettings()
  if (!on || !portfolio.data) {
    // Real mode (or still loading): the wheel with the tagline instead of a total.
    return (
      <View style={{ minHeight: HERO_H, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <CoinRing3D
          height={HERO_H}
          dim={0.4}
          style={{ position: 'absolute', left: -16, right: -16, top: 0, borderRadius: 24 }}
        />
        <Label>{on ? 'Your money' : 'Solana themes · safety-checked'}</Label>
        <Text style={[styles.title, HERO_SHADOW, { textAlign: 'center', fontSize: 26 }]}>
          {on ? '…' : 'Only the safe coins.'}
        </Text>
      </View>
    )
  }
  const open = (purchases.data ?? []).filter((p) => !p.cashedOut)
  let value = 0
  let paid = 0
  let priced = true
  for (const p of open) {
    const v = valuePurchase(p, prices)
    if (v.valueUsd == null) priced = false
    else value += v.valueUsd
    paid += p.paidUsd
  }
  const earlier = untracked(portfolio.data.holdings, open).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
  const inBaskets = value + earlier
  const change = priced && paid > 0 ? (value - paid) / paid : null
  const usdc = portfolio.data.usdc
  const empty = inBaskets === 0 && open.length === 0
  return (
    <View style={{ minHeight: HERO_H, paddingVertical: 18, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      {/* The coin wheel behind the total, dimmed so the number stays readable. */}
      <CoinRing3D
        height={HERO_H}
        dim={0.4}
        style={{ position: 'absolute', left: -16, right: -16, top: 0, borderRadius: 24 }}
      />
      <Label>Your money</Label>
      <Pressable
        onPress={toggleHidden}
        accessibilityRole="button"
        accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}
        hitSlop={10}
      >
        <CountUp
          value={usdc + inBaskets}
          format={usd}
          style={[styles.bigNumber, HERO_SHADOW, { textAlign: 'center' }]}
        />
      </Pressable>
      {empty ? (
        <>
          <Text style={[styles.body, { color: palette.text2 }]}>You have {secret(usdc)} demo USDC</Text>
          <Text style={styles.muted}>Pick a theme below and buy it as one basket.</Text>
        </>
      ) : (
        <View style={[styles.row, { justifyContent: 'center' }]}>
          <Text style={[styles.body, { color: palette.text2 }]}>
            {secret(usdc)} demo USDC + {usd(inBaskets)} in baskets
          </Text>
          {change != null ? <PnL pct={change} /> : null}
        </View>
      )}
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          hitSlop={8}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
        >
          <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi, letterSpacing: 0.4 }}>My baskets ›</Text>
        </Pressable>
      ) : null}
    </View>
  )
}
