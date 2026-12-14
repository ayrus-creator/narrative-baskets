import { useQueryClient } from '@tanstack/react-query'
import * as Sharing from 'expo-sharing'
import { ComponentRef, useRef, useState } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { Alert, Share, StyleSheet, Text, View } from 'react-native'
import { captureRef } from 'react-native-view-shot'
import { OrbitSystem } from '@/components/orbit'
import { fonts, palette } from '@/components/theme'
import { Button, Glow } from '@/components/ui'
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
        backgroundColor: palette.bg,
        padding: 24,
        justifyContent: 'space-between',
        overflow: 'hidden',
      }}
    >
      <LinearGradient
        colors={[palette.wine, palette.bg]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Glow opacity={0.6} style={{ left: 120, top: -80, right: -80, bottom: 160 }} />
      <Text style={{ color: palette.text2, fontFamily: fonts.bodySemi, fontSize: 11, letterSpacing: 2.4 }}>
        NARRATIVE BASKETS
      </Text>
      <View style={{ gap: 14 }}>
        <OrbitSystem
          id={d.themeName}
          name={d.themeName}
          moons={d.coins.map((symbol) => ({ symbol }))}
          height={130}
          max={6}
          turnMs={40_000}
        />
        <Text
          style={{ color: palette.text, fontFamily: fonts.display, fontSize: 28, lineHeight: 33, letterSpacing: -0.6 }}
        >
          {shareHeadline(d.themeName, d.coins.length, d.rejected, d.bought)}
        </Text>
        <Text style={{ color: palette.text2, fontFamily: fonts.bodyMedium, fontSize: 15 }}>
          {d.coins.slice(0, 8).join(' · ')}
        </Text>
        {d.trend ? (
          <Text style={{ color: palette.warm2, fontFamily: fonts.display, fontSize: 15 }}>{d.trend} this week</Text>
        ) : null}
      </View>
      <Text style={{ color: palette.text2, fontFamily: fonts.body, fontSize: 11 }}>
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
