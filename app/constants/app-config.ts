import { createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'
import type { MwaIdentity } from '@/lib/mwa'

/** Mainnet only: the baskets buy real tokens. */
export class AppConfig {
  /** Public RPC, no key. The app reads nothing from it directly; the wallet sends the transactions. */
  static cluster: SolanaCluster = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })
  /**
   * The app identity the wallet shows when it asks to authorize (connect AND sign). Not the Render
   * server: Phantom's domain safety check blocks the free onrender.com subdomain ("Request blocked -
   * This dApp could be malicious"). No icon: MWA resolves it relative to `uri`, and github.com only
   * redirects repository files to raw.githubusercontent.com, another domain.
   */
  static identity: MwaIdentity = {
    name: 'Narrative Baskets',
    uri: 'https://github.com/ayrus-creator/narrative-baskets',
  }
  /**
   * The basket engine (server/), live on Render. Override with EXPO_PUBLIC_API_URL (read when Metro
   * bundles, so it applies to `expo start` sessions as well as EAS builds), e.g. http://localhost:8787.
   * The app holds no API keys: the server keeps them.
   */
  static apiUrl: string = (process.env.EXPO_PUBLIC_API_URL || 'https://narrative-baskets.onrender.com').replace(
    /\/+$/,
    '',
  )
}
