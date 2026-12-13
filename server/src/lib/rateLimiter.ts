/**
 * Spaces request starts evenly (requestsPerMinute) and caps how many run at once.
 */
export class RateLimiter {
  private readonly intervalMs: number;
  private nextStart = 0;
  private running = 0;
  private queue: Array<() => void> = [];

  constructor(
    requestsPerMinute: number,
    private readonly maxConcurrency: number,
  ) {
    this.intervalMs = 60_000 / requestsPerMinute;
  }

  /** Push the next start back, e.g. after a 429. */
  pause(ms: number): void {
    this.nextStart = Math.max(this.nextStart, Date.now() + ms);
  }

  async schedule<T>(task: () => Promise<T>): Promise<T> {
    if (this.running >= this.maxConcurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.running++;
    try {
      const now = Date.now();
      const start = Math.max(now, this.nextStart);
      this.nextStart = start + this.intervalMs;
      if (start > now) await sleep(start - now);
      return await task();
    } finally {
      this.running--;
      this.queue.shift()?.();
    }
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
