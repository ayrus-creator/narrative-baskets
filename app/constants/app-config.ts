import { createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'
import type { MwaIdentity } from '@/lib/mwa'

/** Mainnet only: the baskets buy real tokens. */
export class AppConfig {
  /** Public RPC, no key. The app reads nothing from it directly; the wallet sends the transactions. */
  static cluster: SolanaCluster = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })
  /**
   * Shown by the wallet when it asks to authorize. MWA needs an absolute https URI; the icon is relative
   * to it (the server serves /icon.png). Same chain (cluster.id, solana:mainnet) for connect and signing.
   */
  static identity: MwaIdentity = {
    name: 'Narrative Baskets',
    uri: 'https://narrative-baskets.onrender.com',
    icon: 'icon.png',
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
