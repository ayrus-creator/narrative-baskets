import AsyncStorage from '@react-native-async-storage/async-storage'
import { Address, Base64EncodedWireTransaction, Signature } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createDefaultClient, SolanaCluster } from '@wallet-ui/react-native-kit'
import { toUint8Array } from 'js-base64'
import { createContext, PropsWithChildren, useContext, useMemo } from 'react'
import { ChainLookup, findSent } from '@/lib/find-sent'
import { createMwa, MwaIdentity, SendOutcome, StoredWallet, walletName } from '@/lib/mwa'
import { nativeOpenSession } from '@/lib/mwa-native'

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
  /** The connected wallet's name ("Phantom"), when it can be told from what it reported. */
  walletName?: string
  /**
   * For each unsigned transaction, the signature it landed with, if it's on-chain (used after the
   * wallet timed out). Pass the same `cache` across polls.
   */
  findSent: (transactions: Uint8Array[], cache: Map<string, Uint8Array | null>) => Promise<(string | undefined)[]>
  /** Current block height ("confirmed"). */
  blockHeight: () => Promise<number>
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

  const rpc = useMemo(() => createDefaultClient(cluster).rpc, [cluster])
  const chainLookup = useMemo<ChainLookup>(
    () => ({
      async recentSignatures(owner) {
        const r = await rpc.getSignaturesForAddress(owner as Address, { limit: 20, commitment: 'confirmed' }).send()
        return r.map((x) => x.signature)
      },
      async transactionWire(signature) {
        const tx = await rpc
          .getTransaction(signature as Signature, {
            encoding: 'base64',
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed',
          })
          .send()
        return tx ? toUint8Array(tx.transaction[0]) : null
      },
      async blockHeight() {
        return Number(await rpc.getBlockHeight({ commitment: 'confirmed' }).send())
      },
    }),
    [rpc],
  )

  const mwa = useMemo(() => {
    return createMwa({
      openSession: nativeOpenSession,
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
  }, [chain, identity, rpc])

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
      walletName: walletName(stored?.walletUriBase),
      findSent: (transactions, cache) =>
        account ? findSent(chainLookup, account.address, transactions, cache) : Promise.resolve([]),
      blockHeight: () => chainLookup.blockHeight(),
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
  }, [stored, chain, mwa, chainLookup, queryClient, queryKey])

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

function toAccount(w: StoredWallet | null | undefined): WalletAccount | undefined {
  return w ? { address: w.address as Address, label: w.label } : undefined
}
