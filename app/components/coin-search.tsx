import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { memo, useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { ChromeCoin } from '@/components/chrome-coin'
import { useSettings } from '@/components/settings-provider'
import { Button, Muted, PnL, colors, styles } from '@/components/ui'
import { fonts } from '@/components/theme'
import { api, SearchHit } from '@/lib/api'
import { price } from '@/lib/chart-math'
import { plainError } from '@/lib/errors'
import { addRecent, clearRecent, loadRecent, RecentCoin } from '@/lib/recent-searches'

export const SEARCH_DEBOUNCE_MS = 350

/** `value`, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function openCoin(c: RecentCoin & { mint?: string | null }) {
  router.push({
    pathname: '/coin/[id]',
    params: { id: c.id, symbol: c.symbol, name: c.name, ...(c.mint ? { mint: c.mint } : {}) },
  })
}

/** A coin logo at one fixed small size, cached on disk (expo-image); no shine, so nothing animates in the list. */
export const LOGO_SIZE = 34
const Logo = memo(function Logo({ uri, symbol, dark }: { uri: string | null; symbol: string; dark?: boolean }) {
  return <ChromeCoin symbol={symbol} image={uri} size={LOGO_SIZE} shine={false} finish={dark ? 'dark' : 'chrome'} />
})

/**
 * "Search any coin…" on Explore: every CoinGecko coin on any chain, by market cap rank, 25 at a time with "Show
 * more"; recent searches kept on the phone. Coins without a Solana mint open too (price and chart only).
 */
export function CoinSearch({ debounceMs = SEARCH_DEBOUNCE_MS }: { debounceMs?: number }) {
  useSettings() // prices follow the display currency
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const q = useDebounced(text.trim(), debounceMs)
  const searching = q.length >= 2
  const results = useInfiniteQuery({
    queryKey: ['search', q.toLowerCase()],
    queryFn: ({ pageParam }) => api.search(q, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    enabled: searching,
  })
  const recent = useQuery({ queryKey: ['recent-searches'], queryFn: loadRecent })
  const hits = results.data?.pages.flatMap((pg) => pg.results) ?? []

  const pick = useCallback(
    async (hit: SearchHit | RecentCoin) => {
      const coin = { id: hit.id, name: hit.name, symbol: hit.symbol, thumb: hit.thumb }
      qc.setQueryData(['recent-searches'], await addRecent(coin))
      openCoin({ ...coin, mint: 'mint' in hit ? hit.mint : undefined })
    },
    [qc],
  )

  const showRecent = !searching && (focused || text.length > 0) && (recent.data?.length ?? 0) > 0
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.between, styles.searchBox]}>
        <Text style={{ color: colors.muted, fontSize: 16 }}>⌕</Text>
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Search any coin…"
          placeholderTextColor={colors.muted}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Search any coin"
          style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 10 }}
        />
        {text ? (
          <Pressable
            onPress={() => setText('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={10}
          >
            <Text style={{ color: colors.muted, fontSize: 16 }}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      {searching ? (
        <View style={styles.card}>
          {results.isPending ? (
            <View style={styles.row}>
              <ActivityIndicator color={colors.primary} />
              <Muted>Searching…</Muted>
            </View>
          ) : hits.length === 0 && results.isError ? (
            <Muted>{plainError(results.error).text}</Muted>
          ) : hits.length === 0 ? (
            <Muted>No coins match “{q}”.</Muted>
          ) : (
            <>
              {hits.map((h) => (
                <ResultRow key={h.id} hit={h} onPick={pick} />
              ))}
              {results.hasNextPage ? (
                <Button
                  title={results.isFetchingNextPage ? 'Loading…' : 'Show more'}
                  variant="secondary"
                  disabled={results.isFetchingNextPage}
                  onPress={() => void results.fetchNextPage()}
                />
              ) : null}
              {/* A failed "Show more" keeps the results already shown. */}
              {results.isFetchNextPageError ? <Muted>{plainError(results.error).text}</Muted> : null}
              <CoinGeckoAttribution />
            </>
          )}
        </View>
      ) : showRecent ? (
        <View style={styles.card}>
          <View style={styles.between}>
            <Muted>Recent searches</Muted>
            <Pressable
              onPress={async () => {
                await clearRecent()
                qc.setQueryData(['recent-searches'], [])
              }}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Text style={{ color: colors.primary, fontFamily: fonts.bodySemi }}>Clear</Text>
            </Pressable>
          </View>
          {recent.data!.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => void pick(c)}
              accessibilityRole="button"
              style={[styles.row, { paddingVertical: 4 }]}
            >
              <Logo uri={c.thumb} symbol={c.symbol} />
              <Text style={styles.body}>
                {c.symbol} <Text style={styles.muted}>{c.name}</Text>
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

/** One result. Memoized; every coin opens (coins off Solana: price and chart only, marked "not on Solana"). */
const ResultRow = memo(function ResultRow({
  hit,
  onPick,
}: {
  hit: SearchHit
  onPick: (h: SearchHit) => void | Promise<void>
}) {
  const off = !hit.onSolana
  return (
    <Pressable
      onPress={() => void onPick(hit)}
      accessibilityRole="button"
      accessibilityLabel={`${hit.name} (${hit.symbol})${off ? ', not on Solana' : ''}`}
      style={({ pressed }) => [styles.between, { paddingVertical: 6, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.row, { flexShrink: 1, flexWrap: 'nowrap' }]}>
        <Logo uri={hit.thumb} symbol={hit.symbol} dark={off} />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.body} numberOfLines={1}>
            {hit.name}
          </Text>
          <Muted>
            {hit.marketCapRank != null ? `#${hit.marketCapRank} · ` : ''}
            {off ? `${hit.symbol} · not on Solana` : hit.symbol}
          </Muted>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.body}>{price(hit.priceUsd)}</Text>
        {hit.change24h != null ? <PnL pct={hit.change24h} /> : null}
      </View>
    </Pressable>
  )
})
