import AsyncStorage from '@react-native-async-storage/async-storage'
import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol'
import { Address, Base64EncodedWireTransaction } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createDefaultClient, SolanaCluster } from '@wallet-ui/react-native-kit'
import { createContext, PropsWithChildren, useContext, useMemo } from 'react'
import { createMwa, MwaIdentity, MwaTransact, SendOutcome, StoredWallet } from '@/lib/mwa'

export interface WalletAccount {
  address: Address
  label: string
}

export interface WalletContextValue {
  account?: WalletAccount
  chain: string
  connect: () => Promise<WalletAccount>
  disconnect: () => Promise<void>
  /**
   * Sign and send pre-built, serialized transactions in ONE Mobile Wallet Adapter session
   * (signAndSendTransactions, or signTransactions + RPC as a fallback). One outcome per transaction, in order.
   */
  signAndSendSerialized: (transactions: Uint8Array[]) => Promise<SendOutcome[]>
}

const WalletContext = createContext<WalletContextValue>({} as WalletContextValue)

export function useWallet() {
  return useContext(WalletContext)
}

/** Mobile Wallet Adapter used directly (lib/mwa.ts): works with Phantom, Solflare, and Seed Vault on Seeker. */
export function WalletProvider({
  children,
  cluster,
  identity,
}: PropsWithChildren<{ cluster: SolanaCluster; identity: MwaIdentity }>) {
  const chain = cluster.id
  const queryClient = useQueryClient()
  const queryKey = useMemo(() => ['mwa-wallet', chain], [chain])

  const mwa = useMemo(() => {
    const rpc = createDefaultClient(cluster).rpc
    return createMwa({
      transact: transact as unknown as MwaTransact,
      store: AsyncStorage,
      chain,
      identity,
      sendRaw: (base64) =>
        rpc
          .sendTransaction(base64 as Base64EncodedWireTransaction, {
            encoding: 'base64',
            preflightCommitment: 'confirmed',
            maxRetries: 5n,
          })
          .send(),
    })
  }, [chain, cluster, identity])

  const { data: stored } = useQuery({ queryKey, queryFn: () => mwa.load() })

  const value = useMemo<WalletContextValue>(() => {
    const account = toAccount(stored)

    async function remember(next: StoredWallet | null) {
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
    }

    return {
      account,
      chain,
      async connect() {
        const next = await mwa.connect()
        await remember(next)
        return toAccount(next)!
      },
      async disconnect() {
        await mwa.disconnect()
        await remember(null)
      },
      async signAndSendSerialized(transactions) {
        if (!account) throw new Error('Connect a wallet first')
        try {
          return (await mwa.signAndSend(transactions, account.address)).outcomes
        } finally {
          // The session may have replaced or refreshed the stored authorization.
          await remember(await mwa.load())
        }
      },
    }
  }, [stored, chain, mwa, queryClient, queryKey])

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

function toAccount(w: StoredWallet | null | undefined): WalletAccount | undefined {
  return w ? { address: w.address as Address, label: w.label } : undefined
}
