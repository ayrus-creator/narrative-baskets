import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren } from 'react'
import { ApprovalProvider } from '@/components/approval-sheet'
import { ModeProvider, useMode } from '@/components/mode-provider'
import { SettingsProvider } from '@/components/settings-provider'
import { WalletProvider } from '@/components/wallet-provider'
import { AppConfig } from '@/constants/app-config'
import { retryDelay, retryTransient } from '@/lib/errors'

const queryClient = new QueryClient({
  // A sleeping server or a dropped connection is retried quietly; screens show "Loading live market data…".
  defaultOptions: { queries: { retry: retryTransient, retryDelay } },
})

export function AppProviders({ children }: PropsWithChildren) {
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
