import AsyncStorage from '@react-native-async-storage/async-storage'
import { Address, Base64EncodedWireTransaction, Signature } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createDefaultClient, SolanaCluster } from '@wallet-ui/react-native-kit'
import * as SecureStore from 'expo-secure-store'
import { fromUint8Array, toUint8Array } from 'js-base64'
import { createContext, PropsWithChildren, useContext, useMemo } from 'react'
import { useApproval } from '@/components/approval-sheet'
import { api } from '@/lib/api'
import { ChainLookup, findSent } from '@/lib/find-sent'
import {
  ApprovalSummary,
  InstantKey,
  instantAllowed,
  instantKeyName,
  keyFromSeed,
  newInstantKey,
  seedFromText,
  seedToText,
  signWith,
} from '@/lib/instant'
import {
  createMwa,
  firstSignature,
  loadExperiments,
  MwaIdentity,
  SendOutcome,
  StoredWallet,
  walletName,
} from '@/lib/mwa'

import { nativeOpenSession } from '@/lib/mwa-native'
import { mwaLog } from '@/lib/smoke-test'

/** What a signing request gives back (see lib/mwa.ts SignAndSendResult). */
export interface SignedBatch {
  outcomes: SendOutcome[]
  transactions: Uint8Array[]
  lastValidBlockHeight?: number
}

export interface WalletAccount {
  address: Address
  label: string
  /** The in-app "Try instantly" demo account (devnet only), not a Mobile Wallet Adapter wallet. */
  instant?: boolean
}

export interface WalletContextValue {
  account?: WalletAccount
  chain: string
  connect: () => Promise<WalletAccount>
  disconnect: () => Promise<void>
  /**
   * Sign and send pre-built, serialized transactions in ONE Mobile Wallet Adapter session
   * (signAndSendTransactions, or signTransactions + RPC as a fallback), each with a fresh blockhash written
   * in right before its request. One outcome per transaction, in order, plus the transactions as signed.
   */
  signAndSendSerialized: (transactions: Uint8Array[], summary?: ApprovalSummary) => Promise<SignedBatch>
  /** Whether "Try instantly" is offered here (Demo mode / devnet only). */
  instantAllowed: boolean
  /** Create (or reuse) the in-app devnet demo account. Refused outside devnet. */
  tryInstantly: () => Promise<WalletAccount>
  /** The account signed in with Sign In With Solana (verified by the server) when it connected. */
  signedIn: boolean
  /** The connected wallet's name ("Phantom"), when it can be told from what it reported. */
  walletName?: string
  /**
   * For each unsigned transaction, the signature it landed with, if it's on-chain (used after the
   * wallet timed out). Pass the same `cache` across polls.
   */
  findSent: (transactions: Uint8Array[], cache: Map<string, Uint8Array | null>) => Promise<(string | undefined)[]>
  /** Current block height ("confirmed"). */
  blockHeight: () => Promise<number>
  /** Latest blockhash ("confirmed"). */
  latestBlockhash: () => Promise<{ blockhash: string; lastValidBlockHeight: number }>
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

  const latestBlockhash = useMemo(
    () => async () => {
      const { context, value } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
      return {
        blockhash: value.blockhash as string,
        lastValidBlockHeight: Number(value.lastValidBlockHeight),
        slot: Number(context.slot),
      }
    },
    [rpc],
  )

  const mwa = useMemo(() => {
    return createMwa({
      log: mwaLog,
      experiments: () => loadExperiments(AsyncStorage),
      openSession: nativeOpenSession,
      store: AsyncStorage,
      chain,
      identity,
      latestBlockhash,
      sendRaw: (base64) =>
        rpc
          .sendTransaction(base64 as Base64EncodedWireTransaction, {
            encoding: 'base64',
            preflightCommitment: 'confirmed',
            maxRetries: 5n,
          })
          .send(),
    })
  }, [chain, identity, rpc, latestBlockhash])

  const { data: stored } = useQuery({ queryKey, queryFn: () => mwa.load() })

  // "Try instantly": an in-app devnet key in secure storage. Never loaded, created or used on mainnet.
  const allowInstant = instantAllowed(chain)
  const instantQueryKey = useMemo(() => ['instant-key', chain], [chain])
  const { data: instantKey } = useQuery({
    queryKey: instantQueryKey,
    enabled: allowInstant,
    queryFn: async (): Promise<InstantKey | null> => {
      const text = await SecureStore.getItemAsync(instantKeyName(chain)).catch(() => null)
      return text ? keyFromSeed(seedFromText(text)) : null
    },
  })
  const approve = useApproval()

  const value = useMemo<WalletContextValue>(() => {
    const instant = allowInstant && !stored && instantKey ? instantKey : null
    const account = instant
      ? { address: instant.address as Address, label: 'Demo account', instant: true }
      : toAccount(stored)

    async function remember(next: StoredWallet | null) {
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
    }

    return {
      account,
      chain,
      async connect() {
        // Sign In With Solana: a one-time payload from the server, signed in the connect prompt. Without the
        // server (or a wallet that can't), it's a plain connect.
        const payload = await Promise.race([
          api.siwsPayload().catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 6_000)),
        ])
        const { signInResult, ...next } = await mwa.connect(payload ? { signInPayload: { ...payload } } : {})
        let saved: StoredWallet = next
        if (payload && signInResult) {
          try {
            const v = await api.siwsVerify({ payload, result: signInResult })
            if (v.verified && v.address === next.address) {
              saved = (await mwa.markSignedIn(next.address)) ?? next
              if (v.identity) queryClient.setQueryData(['identity', next.address], v.identity)
            }
          } catch (e) {
            mwaLog(`Sign In With Solana not verified: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
        await remember(saved)
        return toAccount(saved)!
      },
      async disconnect() {
        if (instant) {
          await SecureStore.deleteItemAsync(instantKeyName(chain))
          queryClient.setQueryData(instantQueryKey, null)
          return
        }
        await mwa.disconnect()
        await remember(null)
      },
      instantAllowed: allowInstant,
      async tryInstantly() {
        if (!allowInstant) throw new Error('The instant demo account is only for Demo mode (devnet).')
        let key = instantKey ?? null
        if (!key) {
          key = newInstantKey()
          await SecureStore.setItemAsync(instantKeyName(chain), seedToText(key.seed))
          queryClient.setQueryData(instantQueryKey, key)
        }
        return { address: key.address as Address, label: 'Demo account', instant: true }
      },
      signedIn: !instant && !!stored?.signedInAt,
      walletName: walletName(stored?.walletUriBase),
      findSent: (transactions, cache) =>
        account ? findSent(chainLookup, account.address, transactions, cache) : Promise.resolve([]),
      blockHeight: () => chainLookup.blockHeight(),
      latestBlockhash,
      async signAndSendSerialized(transactions, summary) {
        if (!account) throw new Error('Connect a wallet first')
        if (instant) {
          const ok = await approve(summary ?? { title: 'Approve this transaction?', pay: '–', get: [] })
          if (!ok) throw Object.assign(new Error('Cancelled in the approval sheet'), { code: 'ERROR_NOT_SIGNED' })
          const signed = transactions.map((t) => signWith(t, instant))
          const outcomes: SendOutcome[] = []
          for (const tx of signed) {
            try {
              await rpc
                .sendTransaction(fromUint8Array(tx) as Base64EncodedWireTransaction, {
                  encoding: 'base64',
                  preflightCommitment: 'confirmed',
                  maxRetries: 5n,
                })
                .send()
              outcomes.push({ signature: firstSignature(tx) })
            } catch (e) {
              outcomes.push({ error: e instanceof Error ? e.message : String(e) })
            }
          }
          return { outcomes, transactions: signed }
        }
        try {
          const r = await mwa.signAndSend(transactions, account.address)
          return { outcomes: r.outcomes, transactions: r.transactions, lastValidBlockHeight: r.lastValidBlockHeight }
        } finally {
          // The session may have replaced or refreshed the stored authorization.
          await remember(await mwa.load())
        }
      },
    }
  }, [
    stored,
    chain,
    mwa,
    chainLookup,
    latestBlockhash,
    queryClient,
    queryKey,
    allowInstant,
    instantKey,
    instantQueryKey,
    approve,
    rpc,
  ])

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

function toAccount(w: StoredWallet | null | undefined): WalletAccount | undefined {
  return w ? { address: w.address as Address, label: w.label } : undefined
}
