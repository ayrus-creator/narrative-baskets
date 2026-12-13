import { config } from "../config.js";
import { TtlCache } from "../lib/cache.js";
import { fetchJson } from "../lib/http.js";
import { RateLimiter } from "../lib/rateLimiter.js";
import type { JupiterQuote, QuoteSource } from "./types.js";

export class JupiterClient implements QuoteSource {
  private readonly limiter = new RateLimiter(config.jupiter.requestsPerMinute, config.jupiter.maxConcurrency);

  constructor(private readonly cache: TtlCache) {}

  quote(inputMint: string, outputMint: string, amountRaw: bigint): Promise<JupiterQuote> {
    const qs = new URLSearchParams({
      inputMint,
      outputMint,
      amount: amountRaw.toString(),
      slippageBps: String(config.jupiter.slippageBps),
    });
    const url = `${config.jupiter.quoteUrl}?${qs}`;
    return this.cache.wrap(`jup:${url}`, config.cacheTtlSec.jupiterQuote, () =>
      fetchJson<JupiterQuote>(url, { limiter: this.limiter, maxRetries: config.jupiter.maxRetries }),
    );
  }
}
