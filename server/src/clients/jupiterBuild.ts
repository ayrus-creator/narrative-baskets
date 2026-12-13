import { config } from "../config.js";
import { fetchJson } from "../lib/http.js";
import { RateLimiter } from "../lib/rateLimiter.js";
import type { JupiterBuild, SwapBuildParams, SwapBuildSource } from "./types.js";

/**
 * Jupiter Swap API V2 GET /build: a quote plus the raw instructions of the swap for `taker`
 * (https://developers.jup.ag/docs/swap/build). We compile them into an unsigned v0 transaction
 * that the user's wallet signs and sends itself; /build transactions are not sent through /execute.
 * Keyless works (rate-limited); JUPITER_API_KEY, if set, is sent as x-api-key from the server only.
 */
export class JupiterBuildClient implements SwapBuildSource {
  private readonly limiter: RateLimiter;

  constructor(private readonly apiKey: string | undefined = process.env.JUPITER_API_KEY || undefined) {
    const rpm = Number(process.env.JUPITER_REQUESTS_PER_MINUTE) || (this.apiKey ? config.jupiter.build.keyedRequestsPerMinute : config.jupiter.build.keylessRequestsPerMinute);
    this.limiter = new RateLimiter(rpm, config.jupiter.build.maxConcurrency);
  }

  build(p: SwapBuildParams): Promise<JupiterBuild> {
    const qs = new URLSearchParams({
      inputMint: p.inputMint,
      outputMint: p.outputMint,
      amount: p.amountRaw.toString(),
      taker: p.taker,
      slippageBps: String(p.slippageBps),
      ...(p.excludeDexes?.length ? { excludeDexes: p.excludeDexes.join(",") } : {}),
      ...(p.maxAccounts ? { maxAccounts: String(p.maxAccounts) } : {}),
    });
    return fetchJson<JupiterBuild>(`${config.jupiter.build.url}?${qs}`, {
      headers: this.apiKey ? { "x-api-key": this.apiKey } : {},
      limiter: this.limiter,
      maxRetries: config.jupiter.maxRetries,
    });
  }
}
