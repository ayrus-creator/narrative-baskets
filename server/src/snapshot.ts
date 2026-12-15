import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config.js";
import type { Deps } from "./context.js";
import { AuthorityInspector } from "./engine/authority.js";
import { type BasketResult, buildBasket } from "./engine/basket.js";
import { type NarrativeList, type NarrativeSummary, type WatchCoin, listNarratives, markDuplicates, onWatchlist, shortReason } from "./engine/narratives.js";
import { isSmallOrbit } from "./engine/weights.js";

export interface Snapshot {
  /** When the baskets (prices, gates, exit quotes) were last rebuilt. */
  updatedAt: string;
  /** When the list of basketable themes was last rediscovered (full category scan). */
  universeUpdatedAt: string;
  basketUsd: number;
  narratives: NarrativeList;
  /** Full basket for every theme that passed the pre-filter, including those that failed to form. */
  baskets: Record<string, BasketResult>;
  /** API calls made by the refresh that produced this snapshot (cache misses). */
  refreshCost: { coingecko: number; solanaRpc: number; durationMs: number };
  /**
   * The last full category scan, kept with the snapshot so a restart (the free host sleeps) reuses it until it is
   * universeIntervalMin old instead of rescanning every category on wake.
   */
  universe?: NarrativeList;
  /** Ready-to-draw 7-day sparklines per buyable theme, filled in the background after each rebuild. */
  sparks?: Record<string, Spark>;
}

/** A sparkline: up to SPARK_POINTS values scaled to 0..1 (3 decimals), and the 7-day change. */
export interface Spark {
  v: number[];
  change: number | null;
}

export const SPARK_POINTS = 42;

/** Shrinks a chart series to a small, pre-scaled sparkline (null when there are fewer than 2 points). */
export function toSpark(values: number[], change: number | null): Spark | null {
  const xs = values.filter((x) => Number.isFinite(x));
  if (xs.length < 2) return null;
  const step = Math.max(1, xs.length / SPARK_POINTS);
  const picked: number[] = [];
  for (let i = 0; i < xs.length; i += step) picked.push(xs[Math.floor(i)]!);
  if (picked[picked.length - 1] !== xs[xs.length - 1]) picked.push(xs[xs.length - 1]!);
  const lo = Math.min(...picked);
  const hi = Math.max(...picked);
  const span = hi - lo || 1;
  return { v: picked.map((x) => Math.round(((x - lo) / span) * 1000) / 1000), change };
}

/**
 * Forming planets that hold the very same safe coins are one planet: keep the most specific theme (fewest Solana
 * tokens), then the hottest.
 */
export function dedupeForming(list: NarrativeSummary[]): NarrativeSummary[] {
  const best = new Map<string, NarrativeSummary>();
  for (const n of list) {
    const key = [...(n.passingTokens ?? [])].sort().join(",") || n.id;
    const cur = best.get(key);
    if (!cur || n.solanaTokenCount < cur.solanaTokenCount || (n.solanaTokenCount === cur.solanaTokenCount && n.heat.score > cur.heat.score)) best.set(key, n);
  }
  return list.filter((n) => best.get([...(n.passingTokens ?? [])].sort().join(",") || n.id) === n);
}

export interface SnapshotOptions {
  /** JSON file the snapshot is persisted to (and loaded from on start). */
  file: string;
  basketIntervalMs?: number;
  universeIntervalMs?: number;
  basketUsd?: number;
  log?: (msg: string) => void;
}

/** Counts are optional: fixture deps do not track them. */
type Counted = Deps & { cg?: { requestCount: number }; rpc: Deps["rpc"] & { requestCount?: number } };

/**
 * Keeps a snapshot of full baskets. Every `basketIntervalMs` (15 min) it rebuilds the basket of each
 * theme that passed the pre-filter, Jupiter exit quotes included; every `universeIntervalMs` (3 h)
 * it first rediscovers which themes pass the pre-filter (a full category scan, the expensive part).
 */
export class SnapshotService {
  current: Snapshot | null = null;
  private universe: { list: NarrativeList; at: number } | null = null;
  private running: Promise<Snapshot> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly basketIntervalMs: number;
  private readonly universeIntervalMs: number;
  private readonly basketUsd: number;
  private readonly log: (msg: string) => void;

  constructor(
    private readonly deps: Counted,
    private readonly opts: SnapshotOptions,
  ) {
    this.basketIntervalMs = opts.basketIntervalMs ?? config.snapshot.basketIntervalMin * 60_000;
    this.universeIntervalMs = opts.universeIntervalMs ?? config.snapshot.universeIntervalMin * 60_000;
    this.basketUsd = opts.basketUsd ?? config.exitTest.defaultBasketUsd;
    this.log = opts.log ?? ((m) => console.log(`[snapshot] ${m}`));
  }

  /** Load the last snapshot from disk (served until the first refresh finishes). */
  load(): Snapshot | null {
    try {
      this.current = JSON.parse(readFileSync(this.opts.file, "utf8")) as Snapshot;
      this.log(`loaded ${this.opts.file} (updated ${this.current.updatedAt})`);
      const at = Date.parse(this.current.universeUpdatedAt);
      if (this.current.universe && Number.isFinite(at)) this.universe = { list: this.current.universe, at };
    } catch {
      this.current = null;
    }
    return this.current;
  }

  /** Load from disk, refresh now, then every basketIntervalMs. */
  start(): void {
    const boot = Date.now();
    const saved = this.load();
    this.log(
      saved
        ? `boot: serving the saved snapshot from ${saved.updatedAt}; first scan started now`
        : "boot: no saved snapshot (the host has no persistent disk?); first scan started now, /narratives answers 503 until it is ready",
    );
    const tick = () => this.refresh().catch((e: Error) => this.log(`refresh failed, keeping the previous snapshot: ${e.message}`));
    void this.refresh()
      .then(() => this.log(`boot: first snapshot ready ${((Date.now() - boot) / 1000).toFixed(0)}s after boot`))
      .catch((e: Error) => this.log(`boot: first scan failed after ${((Date.now() - boot) / 1000).toFixed(0)}s: ${e.message}`));
    this.timer = setInterval(tick, this.basketIntervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Rebuild the snapshot. Concurrent calls share one run. */
  refresh(now: number = Date.now()): Promise<Snapshot> {
    this.running ??= this.build(now).finally(() => (this.running = null));
    return this.running;
  }

  private async build(now: number): Promise<Snapshot> {
    const t0 = Date.now();
    const cg0 = this.deps.cg?.requestCount ?? 0;
    const rpc0 = this.deps.rpc.requestCount ?? 0;
    const inspector = new AuthorityInspector(this.deps.rpc);

    if (!this.universe || now - this.universe.at >= this.universeIntervalMs) {
      this.log("rediscovering basketable themes (full category scan)");
      this.universe = { list: await listNarratives(this.deps.src, { chain: inspector, now }), at: now };
    }
    const list = this.universe.list;
    const candidates = list.narratives.map((n) => ({ ...n }));

    const baskets: Record<string, BasketResult> = {};
    for (const n of candidates) {
      baskets[n.id] = await buildBasket(this.deps.src, this.deps.jup, n.id, this.basketUsd, now, inspector);
    }

    const ok: NarrativeSummary[] = [];
    const failed: NarrativeSummary[] = [];
    for (const n of candidates) {
      const b = baskets[n.id]!;
      n.heat = b.heat;
      if (b.status === "ok") {
        n.flag = "basketable";
        n.small = isSmallOrbit(b.tokens.length);
        n.basket = { tokens: b.tokens.map((t) => ({ coinId: t.coinId, symbol: t.symbol, image: t.image ?? null, marketCapUsd: t.marketCapUsd ?? null, weight: t.weight })), unallocatedWeight: b.unallocatedWeight };
        n.riskometer = b.riskometer ? { level: b.riskometer.level, basketVolatility: b.riskometer.basketVolatility } : null;
        n.basketExitCost = b.exitCost?.basketExitCost ?? null;
        ok.push(n);
      } else {
        n.flag = "no_safe_basket";
        n.basket = null;
        const exitFails = b.rejected.filter((r) => r.stage === "exit").map((r) => `${r.symbol}: ${r.reasons.join("; ")}`);
        n.reason = [b.message ?? b.status, ...(exitFails.length ? [`exit test failed for ${exitFails.join(" | ")}`] : [])].join("; ");
        failed.push(n);
      }
    }
    // A theme whose full basket failed with 2-3 tokens still passing every gate (exit test included)
    // is almost there: it joins the watchlist.
    const watchlist = [...list.watchlist.filter((w) => !candidates.some((c) => c.id === w.id))];
    for (const n of failed) {
      const b = baskets[n.id]!;
      const passing = b.rejected.filter((r) => r.stage === "not_selected").map((r) => r.symbol);
      if (onWatchlist(passing.length)) {
        const coins: WatchCoin[] = b.rejected.map((r) => {
          const passed = r.stage === "not_selected";
          const failures =
            r.stage === "history"
              ? [{ check: "history", short: shortReason("history"), plain: r.plain.at(-1) ?? "Not enough price history." }]
              : r.checks.flatMap((c, i) => (c.status === "fail" ? [{ check: c.id, short: shortReason(c.id), plain: r.plain[i] ?? c.name }] : []));
          return { coinId: r.coinId, symbol: r.symbol, name: r.name, mint: r.mint, priceUsd: r.priceUsd ?? null, passed, plain: r.plain, failures: passed ? [] : failures };
        });
        watchlist.push({ ...n, flag: "watchlist", basket: undefined, passingTokens: passing, needed: config.weights.minTokens, coins });
      }
    }
    const forming = dedupeForming(watchlist).sort((a, b) => b.heat.score - a.heat.score);
    markDuplicates(ok);
    ok.sort((a, b) => b.heat.score - a.heat.score);

    const snapshot: Snapshot = {
      updatedAt: new Date(now).toISOString(),
      universeUpdatedAt: new Date(this.universe.at).toISOString(),
      basketUsd: this.basketUsd,
      narratives: { ...list, narratives: ok, duplicateCount: ok.filter((n) => n.duplicate_of).length, noSafeBasket: failed, watchlist: forming },
      baskets,
      refreshCost: { coingecko: (this.deps.cg?.requestCount ?? 0) - cg0, solanaRpc: (this.deps.rpc.requestCount ?? 0) - rpc0, durationMs: Date.now() - t0 },
      universe: list,
      // Last run's sparklines stay until the background pass replaces them.
      sparks: this.current?.sparks ?? {},
    };
    this.current = snapshot;
    this.save(snapshot);
    void this.fillSparks(snapshot);
    this.log(
      `updated: ${ok.length} basketable (${snapshot.narratives.duplicateCount} duplicate), ${failed.length} no_safe_basket, ${forming.length} forming; ` +
        `${snapshot.refreshCost.coingecko} CoinGecko + ${snapshot.refreshCost.solanaRpc} RPC calls in ${(snapshot.refreshCost.durationMs / 1000).toFixed(0)}s`,
    );
    return snapshot;
  }

  /**
   * Computes each buyable theme's 7-day sparkline in the background (never inside a request), one theme at a time
   * so CoinGecko isn't hammered (charts are cached an hour per coin), then saves the snapshot again.
   */
  sparksRunning: Promise<void> | null = null;
  private fillSparks(s: Snapshot): Promise<void> {
    const charts = this.deps.charts;
    if (!charts || this.sparksRunning) return this.sparksRunning ?? Promise.resolve();
    this.sparksRunning = (async () => {
      const sparks: Record<string, Spark> = {};
      for (const n of s.narratives.narratives) {
        const b = s.baskets[n.id];
        if (!b || b.status !== "ok") continue;
        try {
          const coins = b.tokens.map((t) => ({ symbol: t.symbol, mint: t.mint, weight: t.weight }));
          const chart = await charts.basket(n.id, b.category.name, coins, "7d");
          const spark = toSpark(chart.points.map((p) => p.basket), chart.change.basket);
          if (spark) sparks[n.id] = spark;
        } catch {
          // No chart for this theme now: the card shows "No 7-day price history yet".
        }
      }
      if (this.current === s) {
        s.sparks = sparks;
        this.save(s);
      }
    })().finally(() => (this.sparksRunning = null));
    return this.sparksRunning;
  }

  private save(s: Snapshot): void {
    try {
      mkdirSync(dirname(this.opts.file), { recursive: true });
      const tmp = `${this.opts.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(s));
      renameSync(tmp, this.opts.file);
    } catch (e) {
      this.log(`could not write ${this.opts.file}: ${(e as Error).message}`);
    }
  }
}
