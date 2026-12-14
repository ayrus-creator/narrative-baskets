import AsyncStorage from '@react-native-async-storage/async-storage'
import { SolanaCluster } from '@wallet-ui/react-native-kit'
import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react'
import { AppConfig } from '@/constants/app-config'

/**
 * Demo: devnet play money (demo USDC in, mock coins out, the server's treasury pays every fee).
 * Real: mainnet Jupiter swaps with the user's own USDC or SOL. The selection (themes, checks, baskets,
 * prices) is the same live mainnet data in both.
 */
export type AppMode = 'demo' | 'real'
export const MODE_KEY = 'narrative-baskets:mode:v1'

export interface ModeContextValue {
  mode: AppMode
  isDemo: boolean
  cluster: SolanaCluster
  setMode: (m: AppMode) => void
}

const ModeContext = createContext<ModeContextValue>({
  mode: 'demo',
  isDemo: true,
  cluster: AppConfig.devnetCluster,
  setMode: () => {},
})

export const useMode = () => useContext(ModeContext)

export function ModeProvider({ children }: PropsWithChildren) {
  // Demo is the default until the stored choice is read (and for a first launch).
  const [mode, setModeState] = useState<AppMode>('demo')
  useEffect(() => {
    AsyncStorage.getItem(MODE_KEY)
      .then((v) => {
        if (v === 'demo' || v === 'real') setModeState(v)
      })
      .catch(() => {})
  }, [])
  const value = useMemo<ModeContextValue>(
    () => ({
      mode,
      isDemo: mode === 'demo',
      cluster: mode === 'demo' ? AppConfig.devnetCluster : AppConfig.cluster,
      setMode(m) {
        setModeState(m)
        AsyncStorage.setItem(MODE_KEY, m).catch(() => {})
      },
    }),
    [mode],
  )
  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>
}
