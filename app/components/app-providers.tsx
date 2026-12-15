import { QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren, useEffect, useState } from 'react'
import { ApprovalProvider } from '@/components/approval-sheet'
import { ModeProvider, useMode } from '@/components/mode-provider'
import { SettingsProvider } from '@/components/settings-provider'
import { WalletProvider } from '@/components/wallet-provider'
import { AppConfig } from '@/constants/app-config'
import { HYDRATE_WAIT_MS, hydrateThemes, queryClient } from '@/lib/theme-cache'

/** Waits (briefly) for the phone's saved theme list, so the first screen opens with themes instead of a spinner. */
function useHydrated() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    const done = () => live && setReady(true)
    const id = setTimeout(done, HYDRATE_WAIT_MS)
    void hydrateThemes().then(done)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [])
  return ready
}

export function AppProviders({ children }: PropsWithChildren) {
  const hydrated = useHydrated()
  if (!hydrated) return null
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <ModeProvider>
          <ApprovalProvider>
            <ModeWallet>{children}</ModeWallet>
          </ApprovalProvider>
        </ModeProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}

/** The wallet session follows the mode: solana:devnet in Demo, solana:mainnet in Real (one stored authorization each). */
function ModeWallet({ children }: PropsWithChildren) {
  const { mode, cluster } = useMode()
  return (
    <WalletProvider key={mode} cluster={cluster} identity={AppConfig.identity}>
      {children}
    </WalletProvider>
  )
}
