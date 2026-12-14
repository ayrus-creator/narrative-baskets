import { useQueryClient } from '@tanstack/react-query'
import * as Sharing from 'expo-sharing'
import { ComponentRef, useRef, useState } from 'react'
import { Alert, Share, Text, View } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import { Button, colors } from '@/components/ui'
import { api, Basket } from '@/lib/api'
import { trendWord } from '@/lib/format'
import { shareHeadline } from '@/lib/summary'

export interface ShareCardData {
  themeName: string
  /** Symbols of the basket's safe coins. */
  coins: string[]
  rejected: number | null
  trend?: string | null
  /** "I bought …" (My baskets) or "Check out …" (a factsheet before buying). */
  bought: boolean
}

export const shareMessage = (d: ShareCardData) =>
  `${shareHeadline(d.themeName, d.coins.length, d.rejected, d.bought)} · Narrative Baskets`

/** The image: 1080×1080 when captured (rendered at 360 dp, pixel ratio 3). */
export function ShareCardView({ d }: { d: ShareCardData }) {
  return (
    <View
      style={{
        width: 360,
        height: 360,
        backgroundColor: colors.primary,
        padding: 24,
        justifyContent: 'space-between',
      }}
    >
      <Text style={{ color: '#d9d5ff', fontWeight: '700', fontSize: 14, letterSpacing: 1 }}>NARRATIVE BASKETS</Text>
      <View style={{ gap: 12 }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 28, lineHeight: 34 }}>
          {shareHeadline(d.themeName, d.coins.length, d.rejected, d.bought)}
        </Text>
        <Text style={{ color: '#fff', fontSize: 16 }}>{d.coins.slice(0, 8).join(' · ')}</Text>
        {d.trend ? (
          <Text style={{ color: '#d8f36a', fontWeight: '700', fontSize: 15 }}>{d.trend} this week</Text>
        ) : null}
      </View>
      <Text style={{ color: '#d9d5ff', fontSize: 12 }}>
        Every coin passed liquidity, authority, holder and sell-test checks. Not financial advice.
      </Text>
    </View>
  )
}

/**
 * "Share" on My baskets and a basket factsheet: renders the card off-screen, captures it as a PNG and opens the
 * system share sheet. Where image sharing isn't available it shares the text instead.
 */
export function ShareButton({
  categoryId,
  data,
  title = 'Share',
}: {
  categoryId: string
  data: Omit<ShareCardData, 'rejected'> & { rejected?: number | null }
  title?: string
}) {
  const queryClient = useQueryClient()
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [card, setCard] = useState<ShareCardData | null>(null)
  const [busy, setBusy] = useState(false)

  async function onPress() {
    setBusy(true)
    try {
      let rejected = data.rejected ?? null
      if (rejected == null) {
        const b = await queryClient
          .fetchQuery<Basket>({ queryKey: ['basket', categoryId], queryFn: () => api.basket(categoryId) })
          .catch(() => null)
        rejected = b?.rejected.length ?? null
      }
      const d: ShareCardData = { ...data, rejected }
      setCard(d)
      // Two frames: the card mounts and lays out before it's captured.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      try {
        if (!(await Sharing.isAvailableAsync())) throw new Error('image sharing unavailable')
        const uri = await captureRef(ref as Parameters<typeof captureRef>[0], {
          format: 'png',
          quality: 1,
          result: 'tmpfile',
        })
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: shareMessage(d) })
      } catch {
        await Share.share({ message: shareMessage(d) })
      }
    } catch (e) {
      Alert.alert('Share', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setCard(null)
    }
  }

  return (
    <>
      <Button title={title} variant="secondary" onPress={() => void onPress()} loading={busy} />
      {card ? (
        // Off-screen but laid out, so it can be captured.
        <View style={{ position: 'absolute', left: -10_000, top: 0 }} pointerEvents="none">
          <View ref={ref} collapsable={false}>
            <ShareCardView d={card} />
          </View>
        </View>
      ) : null}
    </>
  )
}

export const trendText = (b: Pick<Basket, 'heat'> | undefined) => (b ? trendWord[b.heat.label] : null)
