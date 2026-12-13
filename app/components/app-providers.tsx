import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren } from 'react'
import { WalletProvider } from '@/components/wallet-provider'
import { AppConfig } from '@/constants/app-config'

const queryClient = new QueryClient()

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <WalletProvider cluster={AppConfig.cluster} identity={AppConfig.identity}>
        {children}
      </WalletProvider>
    </QueryClientProvider>
  )
}
