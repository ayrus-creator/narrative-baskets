import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { HttpError } from "../lib/http.js";
import { RateLimiter, sleep } from "../lib/rateLimiter.js";
import type { MintAccountSource, MintAuthorities } from "./types.js";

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

export class SolanaRpcClient implements MintAccountSource {
  private readonly limiter = new RateLimiter(config.solanaRpc.requestsPerMinute, config.solanaRpc.maxConcurrency);

  constructor(
    private readonly cache: TtlCache,
    private readonly url: string = process.env.SOLANA_RPC_URL ?? config.solanaRpc.url,
  ) {}

  mintAuthorities(mint: string): Promise<MintAuthorities | null> {
    return this.cache.wrap(`rpc:mint:${mint}`, config.cacheTtlSec.mintAccount, async () => {
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] });
      for (let attempt = 0; ; attempt++) {
        const res = await this.limiter.schedule(() => fetch(this.url, { method: "POST", headers: { "content-type": "application/json" }, body }));
        if (res.ok) {
          const json = (await res.json()) as GetAccountInfoResponse;
          if (json.error) throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
          return parseMintAccount(json);
        }
        if ((res.status === 429 || res.status >= 500) && attempt < config.solanaRpc.maxRetries) {
          if (res.status === 429) this.limiter.pause(1000 * 2 ** attempt);
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new HttpError(res.status, "solana-rpc getAccountInfo", await res.text().catch(() => ""));
      }
    });
  }
}
