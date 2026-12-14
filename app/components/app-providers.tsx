import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren } from 'react'
import { ModeProvider, useMode } from '@/components/mode-provider'
import { WalletProvider } from '@/components/wallet-provider'
import { AppConfig } from '@/constants/app-config'

const queryClient = new QueryClient()

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <ModeProvider>
        <ModeWallet>{children}</ModeWallet>
      </ModeProvider>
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
