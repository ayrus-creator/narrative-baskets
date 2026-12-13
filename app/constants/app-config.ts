import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'

/** Mainnet only: the baskets buy real tokens. */
export class AppConfig {
  /** Public RPC, no key. The app reads nothing from it directly; the wallet sends the transactions. */
  static cluster: SolanaCluster = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })
  /** Shown by the wallet when it asks to connect; MWA needs an absolute https URI. */
  static identity: DappIdentity = {
    name: 'Narrative Baskets',
    uri: 'https://github.com/ayrus-creator/narrative-baskets',
  }
  /**
   * The basket engine (server/). Set EXPO_PUBLIC_API_URL at build time, e.g. the Render URL.
   * The app holds no API keys: the server keeps them.
   */
  static apiUrl: string = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8787').replace(/\/+$/, '')
}
