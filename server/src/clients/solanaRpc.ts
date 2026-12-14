import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { HttpError } from "../lib/http.js";
import { RateLimiter, sleep } from "../lib/rateLimiter.js";
import type { AccountSummary, ChainSource, MintAuthorities, SignatureStatus, SimulationResult, WalletChain } from "./types.js";

export interface GetAccountInfoResponse {
  result?: {
    value: {
      owner: string;
      data: { program?: string; parsed?: { type: string; info: { mintAuthority?: string | null; freezeAuthority?: string | null; decimals?: number } } } | unknown;
    } | null;
  };
  error?: { code: number; message: string };
}

/**
 * Parse a jsonParsed getAccountInfo response for a mint. Returns null if the
 * account is missing or is not a parsed SPL / Token-2022 mint.
 * In a parsed mint, `mintAuthority` / `freezeAuthority` are null when revoked.
 */
export function parseMintAccount(res: GetAccountInfoResponse): MintAuthorities | null {
  const v = res.result?.value;
  if (!v || typeof v.data !== "object" || v.data === null) return null;
  const data = v.data as { program?: string; parsed?: { type: string; info: { mintAuthority?: string | null; freezeAuthority?: string | null; decimals?: number } } };
  if (data.parsed?.type !== "mint") return null;
  const info = data.parsed.info;
  if (!("mintAuthority" in info) || !("freezeAuthority" in info)) return null;
  return {
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    program: data.program ?? v.owner,
    decimals: info.decimals,
  };
}

export class SolanaRpcClient implements ChainSource, WalletChain {
  private readonly limiter = new RateLimiter(config.solanaRpc.requestsPerMinute, config.solanaRpc.maxConcurrency);
  /** Number of RPC requests sent (cache misses). */
  requestCount = 0;

  constructor(
    private readonly cache: TtlCache,
    private readonly url: string = process.env.SOLANA_RPC_URL ?? config.solanaRpc.url,
  ) {}

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    for (let attempt = 0; ; attempt++) {
      const res = await this.limiter.schedule(() => {
        this.requestCount++;
        return fetch(this.url, { method: "POST", headers: { "content-type": "application/json" }, body });
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: T; error?: { code: number; message: string } };
        if (json.error) {
          // -32429 / "Too many requests" is sometimes returned with HTTP 200.
          if (/too many/i.test(json.error.message) && attempt < config.solanaRpc.maxRetries) {
            this.limiter.pause(1000 * 2 ** attempt);
            await sleep(1000 * 2 ** attempt);
            continue;
          }
          throw new Error(`RPC ${method} error ${json.error.code}: ${json.error.message}`);
        }
        return json.result as T;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < config.solanaRpc.maxRetries) {
        if (res.status === 429) this.limiter.pause(1000 * 2 ** attempt);
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      throw new HttpError(res.status, `solana-rpc ${method}`, await res.text().catch(() => ""));
    }
  }

  mintAuthorities(mint: string): Promise<MintAuthorities | null> {
    return this.cache.wrap(`rpc:mint:${mint}`, config.cacheTtlSec.mintAccount, async () =>
      parseMintAccount({ result: await this.call<GetAccountInfoResponse["result"]>("getAccountInfo", [mint, { encoding: "jsonParsed" }]) }),
    );
  }

  /** Owner and size of each account (null if it does not exist). Batched, cached per address. */
  async accounts(addresses: string[]): Promise<(AccountSummary | null)[]> {
    const key = (a: string) => `rpc:acct:${a}`;
    const missing = [...new Set(addresses.filter((a) => this.cache.get(key(a)) === undefined))];
    for (let i = 0; i < missing.length; i += 100) {
      const batch = missing.slice(i, i + 100);
      const r = await this.call<{ value: Array<{ owner: string; executable: boolean; space?: number; data: [string, string] } | null> }>(
        "getMultipleAccounts",
        [batch, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }],
      );
      batch.forEach((a, j) => {
        const v = r.value[j];
        // Cache "does not exist" as a sentinel so it is not re-fetched.
        this.cache.set(key(a), v ? { owner: v.owner, executable: v.executable, space: v.space ?? 0 } : { missing: true }, config.cacheTtlSec.accountOwner);
      });
    }
    return addresses.map((a) => {
      const v = this.cache.get<AccountSummary | { missing: true }>(key(a));
      return !v || "missing" in v ? null : v;
    });
  }

  async accountData(address: string): Promise<{ owner: string; data: Uint8Array } | null> {
    const v = await this.cache.wrap(`rpc:data:${address}`, config.cacheTtlSec.accountOwner, async () => {
      const r = await this.call<{ value: { owner: string; data: [string, string] } | null }>("getAccountInfo", [address, { encoding: "base64" }]);
      return r.value ? { owner: r.value.owner, data64: r.value.data[0] } : { missing: true as const };
    });
    return "missing" in v ? null : { owner: v.owner, data: Buffer.from(v.data64, "base64") };
  }

  signatures(address: string, limit: number): Promise<string[]> {
    return this.cache.wrap(`rpc:sigs:${address}:${limit}`, config.cacheTtlSec.signatures, async () => {
      const r = await this.call<Array<{ signature: string; err: unknown }>>("getSignaturesForAddress", [address, { limit }]);
      return r.filter((s) => s.err == null).map((s) => s.signature);
    });
  }

  transactionAccountKeys(signature: string): Promise<string[] | null> {
    // Finalized transactions never change: cache for a long time.
    return this.cache.wrap(`rpc:txkeys:${signature}`, config.cacheTtlSec.transaction, async () => {
      const r = await this.call<{ transaction: { message: { accountKeys: Array<{ pubkey: string } | string> } }; meta?: { loadedAddresses?: { writable: string[]; readonly: string[] } } } | null>(
        "getTransaction",
        [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "finalized" }],
      );
      if (!r) return null;
      const keys = r.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
      return [...new Set([...keys, ...(r.meta?.loadedAddresses?.writable ?? []), ...(r.meta?.loadedAddresses?.readonly ?? [])])];
    });
  }

  // --- Wallet reads (uncached: balances and statuses must be current) ---

  async latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
    const r = await this.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
    return r.value;
  }

  async simulate(txBase64: string): Promise<SimulationResult> {
    const r = await this.call<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>("simulateTransaction", [
      txBase64,
      { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
    ]);
    return { err: r.value.err ?? null, unitsConsumed: r.value.unitsConsumed ?? null, logs: r.value.logs ?? [] };
  }

  async balances(owner: string, mint: string): Promise<{ lamports: bigint; tokenRaw: bigint }> {
    const [sol, tokens] = await Promise.all([
      this.call<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
      this.call<{ value: Array<{ account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }> }>("getTokenAccountsByOwner", [
        owner,
        { mint },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]),
    ]);
    const tokenRaw = tokens.value.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
    return { lamports: BigInt(sol.value), tokenRaw };
  }

  async exists(addresses: string[]): Promise<boolean[]> {
    const out: boolean[] = [];
    for (let i = 0; i < addresses.length; i += 100) {
      const batch = addresses.slice(i, i + 100);
      const r = await this.call<{ value: Array<unknown | null> }>("getMultipleAccounts", [batch, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 0, length: 0 } }]);
      out.push(...r.value.map((v) => v != null));
    }
    return out;
  }

  /** Send a signed wire transaction (base64) with a preflight simulation; resolves to its signature. */
  sendTransaction(txBase64: string): Promise<string> {
    return this.call<string>("sendTransaction", [txBase64, { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 5 }]);
  }

  /** Rent-exempt minimum for an account of `size` bytes, lamports. */
  minimumBalance(size: number): Promise<number> {
    return this.cache.wrap(`rpc:rent:${size}`, 86_400, () => this.call<number>("getMinimumBalanceForRentExemption", [size]));
  }

  async lamports(owner: string): Promise<bigint> {
    return BigInt((await this.call<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }])).value);
  }

  /** Every token account of `owner` under `programId`: mint, raw amount and decimals. */
  async tokenAccounts(owner: string, programId: string): Promise<{ mint: string; raw: bigint; decimals: number }[]> {
    const r = await this.call<{ value: Array<{ account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } }> }>(
      "getTokenAccountsByOwner",
      [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }],
    );
    return r.value.map((a) => {
      const i = a.account.data.parsed.info;
      return { mint: i.mint, raw: BigInt(i.tokenAmount.amount), decimals: i.tokenAmount.decimals };
    });
  }

  async signatureStatuses(signatures: string[]): Promise<SignatureStatus[]> {
    const r = await this.call<{ value: Array<{ confirmationStatus?: SignatureStatus["confirmationStatus"]; err: unknown } | null> }>("getSignatureStatuses", [
      signatures,
      { searchTransactionHistory: true },
    ]);
    return signatures.map((signature, i) => {
      const v = r.value[i];
      return { signature, confirmationStatus: v?.confirmationStatus ?? null, err: v?.err ?? null };
    });
  }
}
