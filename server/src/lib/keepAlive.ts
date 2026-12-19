/**
 * Keeps a Render free web service awake by requesting its own public /health every 10 minutes.
 *
 * Render spins a free service down after 15 minutes with no inbound traffic. A request to the
 * service's public URL goes out through Render's edge and back in, so it counts as inbound.
 * This replaces the outside cron-job.org ping, which cron-job.org switches off after 26 failures
 * (it reports Render's own error page as "Response data too big").
 *
 * Render sets RENDER_EXTERNAL_URL by itself; locally it is unset, so this does nothing.
 * Turn it off with KEEPALIVE=0.
 */
export interface KeepAliveOptions {
  /** Base URL of the service. Default: RENDER_EXTERNAL_URL. */
  url?: string;
  /** Default 10 minutes (Render sleeps after 15). */
  everyMs?: number;
  fetchFn?: typeof fetch;
  log?: (message: string) => void;
}

export function startKeepAlive(opts: KeepAliveOptions = {}): { ping: () => Promise<boolean>; stop: () => void } | null {
  const base = opts.url ?? process.env.RENDER_EXTERNAL_URL;
  if (!base || process.env.KEEPALIVE === "0") return null;
  const target = new URL("/health", base).toString();
  const fetchFn = opts.fetchFn ?? fetch;
  const log = opts.log ?? ((m: string) => console.warn(m));
  let failures = 0;

  const ping = async (): Promise<boolean> => {
    try {
      const res = await fetchFn(target, { signal: AbortSignal.timeout(30_000), headers: { "user-agent": "keepalive" } });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (failures) log(`[keepalive] ${target} answering again after ${failures} failed ping(s)`);
      failures = 0;
      return true;
    } catch (e) {
      failures++;
      log(`[keepalive] ping ${target} failed (${failures} in a row): ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };

  const everyMs = opts.everyMs ?? 10 * 60_000;
  const timer = setInterval(() => void ping(), everyMs);
  timer.unref();
  console.log(`[keepalive] pinging ${target} every ${everyMs / 60_000} min`);
  return { ping, stop: () => clearInterval(timer) };
}
