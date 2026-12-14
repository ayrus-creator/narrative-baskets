import { useQuery } from '@tanstack/react-query'
import { Text, View } from 'react-native'
import { fonts, palette } from '@/components/theme'
import { colors, Pill } from '@/components/ui'
import { useWallet } from '@/components/wallet-provider'
import { api, SeekerIdentity } from '@/lib/api'

/**
 * The connected wallet's Seeker identity (server GET /identity/:owner, read from mainnet in both modes):
 * Seeker Genesis Token holder or not, and its .skr name. Not looked up for the in-app demo account.
 */
export function useIdentity(): SeekerIdentity | undefined {
  const { account } = useWallet()
  const owner = account && !account.instant ? account.address : undefined
  const q = useQuery({
    queryKey: ['identity', owner],
    queryFn: () => api.identity(owner!),
    enabled: !!owner,
    staleTime: 10 * 60_000,
    retry: 1,
  })
  return owner ? q.data : undefined
}

/** Header line: "◆ Seeker · alice.skr · ✓ Signed in". Renders nothing without any of them. */
export function IdentityBadge() {
  const id = useIdentity()
  const { signedIn } = useWallet()
  if (!id?.seeker && !id?.skrName && !signedIn) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {id?.seeker ? <Pill text="◆ Seeker" fg={palette.warm2} /> : null}
      {id?.skrName ? <Text style={{ color: colors.text, fontFamily: fonts.display }}>{id.skrName}</Text> : null}
      {signedIn ? (
        <Text style={{ color: palette.text2, fontSize: 12, fontFamily: fonts.bodySemi }}>✓ Signed in with Solana</Text>
      ) : null}
    </View>
  )
}
