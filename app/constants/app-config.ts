import { createSolanaDevnet, createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'
import type { MwaIdentity } from '@/lib/mwa'

/** Two modes (components/mode-provider.tsx): Real buys real tokens on mainnet; Demo plays on devnet. */
export class AppConfig {
  /** Real mode. Public RPC, no key. The app reads nothing from it directly; the wallet sends the transactions. */
  static cluster: SolanaCluster = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })
  /** Demo mode (the default): MWA chain `solana:devnet`. */
  static devnetCluster: SolanaCluster = createSolanaDevnet({ url: 'https://api.devnet.solana.com' })
  /**
   * The app identity the wallet shows when it asks to authorize (connect AND sign): the GitHub Pages site
   * (repo ayrus-creator/ayrus-creator.github.io). Wallets verify it through Android Digital Asset Links:
   * https://ayrus-creator.github.io/.well-known/assetlinks.json names this package and the SHA-256 of the
   * EAS signing certificate. (onrender.com was blocked by Phantom's domain check; github.com couldn't be
   * verified.) The icon resolves against `uri`.
   */
  static identity: MwaIdentity = {
    name: 'Narrative Baskets',
    uri: 'https://ayrus-creator.github.io',
    icon: '/icon.png',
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
