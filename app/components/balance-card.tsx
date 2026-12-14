import { Pressable, Text } from 'react-native'
import { useDemoBook } from '@/components/guardian'
import { useSettings } from '@/components/settings-provider'
import { Card, Muted, PnL, colors, styles } from '@/components/ui'
import { usd } from '@/lib/format'
import { secret } from '@/lib/money'
import { untracked, valuePurchase } from '@/lib/purchases'

/**
 * "Your money: 12.50 demo USDC + $9.80 in baskets (+3.1%)". On Home it opens My baskets.
 * Renders nothing outside Demo mode or without a wallet.
 */
export function BalanceCard({ onPress }: { onPress?: () => void }) {
  const { on, purchases, portfolio, prices } = useDemoBook()
  const { hidden, toggleHidden } = useSettings()
  if (!on || !portfolio.data) return null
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
  return (
    <Card onPress={onPress}>
      {inBaskets === 0 && open.length === 0 ? (
        <>
          <Pressable
            onPress={toggleHidden}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}
          >
            <Text style={styles.h2}>You have {secret(usdc)} demo USDC</Text>
          </Pressable>
          <Muted>Pick a theme below and buy it as one basket.</Muted>
        </>
      ) : (
        <>
          <Muted>Your money · tap to {hidden ? 'show' : 'hide'}</Muted>
          <Pressable
            onPress={toggleHidden}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}
          >
            <Text style={styles.h2}>
              {secret(usdc)} demo USDC + {usd(inBaskets)} in baskets {change != null ? <PnL pct={change} /> : null}
            </Text>
          </Pressable>
        </>
      )}
      {onPress ? <Text style={{ color: colors.primary, fontWeight: '600' }}>My baskets ›</Text> : null}
    </Card>
  )
}
