/**
 * A raw Mobile Wallet Adapter session over the native module of
 * @solana-mobile/mobile-wallet-adapter-protocol (already in the APK): startSession -> invoke(method) ->
 * endSession. Unlike the library's `transact()`, methods are sent exactly as named (see lib/mwa.ts).
 *
 * Native limits (Android module, not changeable from JS): each request times out after 90 s; the wallet
 * has 10 s to accept the association.
 */
// Importing the library registers the headless task its native session relies on.
import '@solana-mobile/mobile-wallet-adapter-protocol'
import { TurboModuleRegistry, type TurboModule } from 'react-native'
import { normalizeNativeError, type MwaOpenSession, type MwaSession, type ProtocolVersion } from '@/lib/mwa'

interface Spec extends TurboModule {
  startSession(config?: { baseUri?: string }): Promise<{ protocol_version: ProtocolVersion }>
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  invoke(method: string, params: Object | undefined): Promise<Object>
  endSession(): Promise<boolean>
}

export const nativeOpenSession: MwaOpenSession = async (run) => {
  const native = TurboModuleRegistry.getEnforcing<Spec>('SolanaMobileWalletAdapter')
  let started = false
  try {
    // No config, as the library's transact() passes it (the module reads an optional baseUri).
    const props = await native.startSession(undefined)
    started = true
    const session: MwaSession = {
      protocolVersion: props.protocol_version,
      async invoke(method, params) {
        try {
          return await native.invoke(method, params)
        } catch (e) {
          throw normalizeNativeError(e)
        }
      },
    }
    return await run(session)
  } catch (e) {
    throw normalizeNativeError(e)
  } finally {
    if (started) await native.endSession().catch(() => undefined)
  }
}
