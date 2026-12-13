import { RateLimiter, sleep } from "./rateLimiter.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    readonly body: string,
  ) {
    super(`HTTP ${status} for ${url}: ${body.slice(0, 300)}`);
  }
}

export interface FetchJsonOptions {
  headers?: Record<string, string>;
  limiter: RateLimiter;
  maxRetries: number;
  /** URL to show in errors (so secrets in query strings never leak). */
  displayUrl?: string;
}

/** GET JSON through a rate limiter, retrying 429 and 5xx with backoff. */
export async function fetchJson<T>(url: string, opts: FetchJsonOptions): Promise<T> {
  const shown = opts.displayUrl ?? url;
  for (let attempt = 0; ; attempt++) {
    const res = await opts.limiter.schedule(() =>
      fetch(url, { headers: { accept: "application/json", ...opts.headers } }),
    );
    if (res.ok) return (await res.json()) as T;
    const body = await res.text().catch(() => "");
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= opts.maxRetries) throw new HttpError(res.status, shown, body);
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
    if (res.status === 429) opts.limiter.pause(wait);
    await sleep(wait);
  }
}
