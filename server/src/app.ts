import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { config } from "./config.js";
import type { Deps } from "./context.js";
import { buildBasket } from "./engine/basket.js";
import { isBasketTf, isCoinTf } from "./engine/charts.js";
import { CoinNotFoundError, SearchBusyError } from "./engine/coinCheck.js";
import { PRICE_RANGES, isPriceKind, isPriceRange } from "./engine/priceChart.js";
import { isCoinImageUrl } from "./engine/coinColor.js";
import { UnknownCategoryError } from "./engine/universe.js";
import { HttpError } from "./lib/http.js";
import { type CoinInfo, DemoError } from "./demo/devnet.js";
import { TREND, coinIndex, themeStatus } from "./demo/guardian.js";
import { plainFailure } from "./engine/explain.js";
import type { Snapshot, SnapshotService } from "./snapshot.js";
import type { NarrativeSummary } from "./engine/narratives.js";
import { SiwsError, SiwsService, type SignInPayload, type SignInResult } from "./identity/siws.js";
import { SwapRequestError, buildSwaps, validateSwapRequest } from "./swap/build.js";

/** Fixed-window counter per key (client IP). */
export class IpRateLimit {
  private readonly hits = new Map<string, { start: number; n: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
  ) {}
  /** Seconds to wait, or 0 if allowed. */
  take(key: string, now = Date.now()): number {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { start: now, n: 1 });
      return 0;
    }
    if (h.n >= this.limit) return Math.ceil((h.start + this.windowMs - now) / 1000);
    h.n++;
    return 0;
  }
}

const SIGNATURES = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const toState = (x: { confirmationStatus: string | null; err: unknown }) =>
  x.err ? "failed" : x.confirmationStatus === "confirmed" || x.confirmationStatus === "finalized" ? "confirmed" : x.confirmationStatus ? "pending" : "not_found";

/** A valid Solana address, or a DemoError(400). */
function demoAddress(v: unknown): string {
  if (typeof v !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) throw new DemoError(400, "userPublicKey must be a Solana address");
  return v;
}

/** Every coin of the snapshot's buyable baskets, with its current (mainnet) price. */
export function snapshotCoins(s: Snapshot): CoinInfo[] {
  const out = new Map<string, CoinInfo>();
  for (const n of s.narratives.narratives) {
    for (const t of s.baskets[n.id]?.tokens ?? []) {
      out.set(t.mint, { coinId: t.coinId, symbol: t.symbol, name: t.name, mint: t.mint, priceUsd: t.priceUsd, decimals: t.metrics.decimals ?? null });
    }
  }
  return [...out.values()];
}

const APP_ICON = new Uint8Array(readFileSync(new URL("../public/icon.png", import.meta.url)));

export interface AppOptions {
  /**
   * Build baskets on request for themes not in the snapshot, or for a non-default size.
   * Off by default: on a public server every such request costs API calls.
   */
  allowLiveBaskets?: boolean;
  /** Allowed CORS origins ("*" or a list). */
  corsOrigin?: string | string[];
}

export function createApp(deps: Deps, snapshots: SnapshotService, opts: AppOptions = {}) {
  const app = new Hono();
  // gzip JSON for the phone (the theme list shrinks ~5x).
  app.use("*", compress());
  app.use("*", cors({ origin: opts.corsOrigin ?? "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));
  const buildLimit = new IpRateLimit(config.swap.buildsPerIpPerMinute);
  // Behind Render's proxy the client IP is the first x-forwarded-for entry.
  const clientIp = (h: (n: string) => string | undefined) => h("x-forwarded-for")?.split(",")[0]?.trim() || h("x-real-ip") || "local";

  const warmingUp = { error: "warming up: the first snapshot is still being built", status: "warming_up" };

  // The app's icon. Not used in the wallet identity: Phantom blocks onrender.com subdomains, so the
  // identity URI is the GitHub repository (app/constants/app-config.ts).
  app.get("/icon.png", (c) => c.body(APP_ICON, 200, { "content-type": "image/png", "cache-control": "public, max-age=86400" }));

  app.get("/health", (c) => c.json({ status: "ok", time: new Date().toISOString(), snapshotUpdatedAt: snapshots.current?.updatedAt ?? null }));

  // Served from the snapshot. Duplicate themes (duplicate_of set) are hidden unless ?all=1.
  app.get("/narratives", (c) => {
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const all = c.req.query("all") === "1";
    const n = s.narratives;
    if (c.req.query("lite") === "1") return c.json(liteList(s, all), 200, { "cache-control": "no-cache" });
    return c.json({
      updatedAt: s.updatedAt,
      universeUpdatedAt: s.universeUpdatedAt,
      basketUsd: s.basketUsd,
      ...n,
      narratives: all ? n.narratives : n.narratives.filter((x) => !x.duplicate_of),
      // Per-coin Forming results are served by GET /watchlist/:id.
      watchlist: n.watchlist.map(({ coins: _coins, ...w }) => w),
    });
  });

  /**
   * A Forming theme (the API's watchlist) in detail: every coin; those passing with their checks, the others
   * grouped by the first check they fail, in plain words. `banner`: "Forming: 2 safe coins so far; an orbit needs 3".
   * `mints` gives the passing coins' ids for their charts.
   */
  app.get("/watchlist/:id", (c) => {
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const w = s.narratives.watchlist.find((x) => x.id === c.req.param("id"));
    if (!w) return c.json({ error: "This planet isn't forming right now." }, 404);
    const coins = w.coins ?? [];
    const passed = coins.filter((x) => x.passed);
    const groups = new Map<string, typeof coins>();
    for (const x of coins.filter((x) => !x.passed)) {
      const key = x.failures[0]?.check ?? "not_evaluated";
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    const passing = w.passingTokens?.length ?? passed.length;
    const needed = w.needed ?? config.weights.minTokens;
    return c.json({
      updatedAt: s.updatedAt,
      id: w.id,
      name: w.name,
      trend: TREND[w.heat.label],
      vsSolana7d: w.heat.relativeStrength,
      needed,
      passing,
      banner: `Forming: ${passing} safe ${passing === 1 ? "coin" : "coins"} so far; an orbit needs ${needed}. Not open for launch yet.`,
      passed,
      failedGroups: [...groups.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([check, list]) => ({ check, title: plainFailure(check, list.length), coins: list })),
    });
  });

  app.get("/baskets/:categoryId", async (c) => {
    const id = c.req.param("categoryId");
    const sizeParam = c.req.query("size");
    const size = sizeParam === undefined ? config.exitTest.defaultBasketUsd : Number(sizeParam);
    if (!Number.isFinite(size) || size <= 0 || size > 10_000_000) {
      return c.json({ error: "size must be a positive number of USD (max 10,000,000)" }, 400);
    }
    const s = snapshots.current;
    const fromSnapshot = s?.baskets[id];
    if (fromSnapshot && size === s!.basketUsd) return c.json({ updatedAt: s!.updatedAt, source: "snapshot", ...fromSnapshot });

    if (opts.allowLiveBaskets) {
      const basket = await buildBasket(deps.src, deps.jup, id, size, Date.now(), deps.rpc);
      return c.json({ updatedAt: basket.generatedAt, source: "live", ...basket }, basket.status === "ineligible" ? 422 : 200);
    }
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    if (fromSnapshot) return c.json({ error: `baskets are precomputed for $${s.basketUsd}; omit size or use size=${s.basketUsd}` }, 400);
    const known = (await deps.src.categories()).some((x) => x.id === id);
    if (!known) throw new UnknownCategoryError(id);
    return c.json({ error: `${id} is not a theme that can hold an orbit in the current snapshot`, updatedAt: s.updatedAt }, 404);
  });

  /**
   * Unsigned swap transactions buying the snapshot basket of `categoryId` for `userPublicKey`.
   * Body: { userPublicKey, inputMint (USDC or SOL mint), amountUsd (1..1000), categoryId }.
   */
  app.post("/swap/build", async (c) => {
    if (!deps.swap) return c.json({ error: "swaps are not enabled on this server" }, 501);
    const wait = buildLimit.take(clientIp((n) => c.req.header(n)));
    if (wait) return c.json({ error: `too many builds; try again in ${wait}s` }, 429, { "Retry-After": String(wait) });
    const body = await c.req.json().catch(() => null);
    const req = validateSwapRequest(body);
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const basket = s.baskets[req.categoryId];
    const listed = s.narratives.narratives.some((n) => n.id === req.categoryId);
    if (!basket || !listed) throw new SwapRequestError(404, `${req.categoryId} is not a buyable theme in the current snapshot`);
    return c.json(await buildSwaps(deps.swap, basket, s.updatedAt, req));
  });

  /** Body: { signatures: string[] } (max 20). Confirmation status of each. */
  app.post("/swap/status", async (c) => {
    if (!deps.swap) return c.json({ error: "swaps are not enabled on this server" }, 501);
    const body = (await c.req.json().catch(() => null)) as { signatures?: unknown } | null;
    const sigs = body?.signatures;
    if (!Array.isArray(sigs) || sigs.length === 0 || sigs.length > 20 || !sigs.every((x) => typeof x === "string" && SIGNATURES.test(x))) {
      return c.json({ error: "signatures must be 1-20 base58 transaction signatures" }, 400);
    }
    const statuses = await deps.swap.chain.signatureStatuses(sigs as string[]);
    return c.json({
      statuses: statuses.map((x) => ({ ...x, state: toState(x) })),
    });
  });

  // --- Identity: Seeker Genesis Token, .skr name, Sign In With Solana; display currencies ---
  const identityLimit = new IpRateLimit(60);
  const siws = new SiwsService();

  /** Whether the wallet holds a Seeker Genesis Token, and its .skr name (mainnet; cached 10 min). */
  app.get("/identity/:owner", async (c) => {
    if (!deps.identity) return c.json({ error: "identity lookups are off on this server" }, 501);
    const owner = demoAddress(c.req.param("owner"));
    const wait = identityLimit.take(clientIp((n) => c.req.header(n)));
    if (wait) throw tooMany(wait);
    return c.json(await deps.identity.get(owner), 200, { "cache-control": "public, max-age=300" });
  });

  /** A one-time Sign In With Solana payload for MWA `authorize` (sign_in_payload). */
  app.get("/siws/payload", (c) => c.json(siws.payload(), 200, { "cache-control": "no-store" }));

  /** Body: { payload, result } (MWA sign_in_result). Verifies the signature and spends the nonce. */
  app.post("/siws/verify", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { payload?: SignInPayload; result?: SignInResult } | null;
    try {
      const address = siws.verify(body?.payload as SignInPayload, body?.result as SignInResult);
      const identity = deps.identity ? await deps.identity.get(address) : null;
      return c.json({ verified: true, address, identity });
    } catch (e) {
      if (e instanceof SiwsError) return c.json({ verified: false, error: e.message }, 401);
      throw e;
    }
  });

  /** Units of USD / INR / EUR per 1 USD, from CoinGecko /exchange_rates (cached 1 h). */
  app.get("/fx", async (c) => {
    if (!deps.fxRates) return c.json({ base: "usd", rates: { usd: 1 } });
    try {
      return c.json({ base: "usd", rates: await deps.fxRates() }, 200, { "cache-control": "public, max-age=1800" });
    } catch {
      return c.json({ error: "exchange rates unavailable right now" }, 503);
    }
  });

  // --- Charts, search and "check any coin" (CoinGecko) ---
  const chartLimit = new IpRateLimit(config.publicLimits.chartsPerMinute);
  const searchLimit = new IpRateLimit(config.publicLimits.searchesPerMinute);
  const coinLimit = new IpRateLimit(config.publicLimits.coinChecksPerMinute);
  const limited = (limit: IpRateLimit, h: (n: string) => string | undefined) => {
    const wait = limit.take(clientIp(h));
    return wait ? ({ error: `too many requests; try again in ${wait}s` } as const) : null;
  };
  const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const COIN_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/i;

  /** OHLCV candles of the coin's most liquid Solana pool. ?tf=1d|7d|30d (default 1d). */
  app.get("/chart/coin/:mint", async (c) => {
    if (!deps.charts) return c.json({ error: "charts are off on this server" }, 501);
    const mint = c.req.param("mint");
    const tf = c.req.query("tf") ?? "1d";
    if (!MINT.test(mint)) return c.json({ error: "mint must be a Solana address" }, 400);
    if (!isCoinTf(tf)) return c.json({ error: "tf must be 1d, 7d or 30d" }, 400);
    const busy = limited(chartLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    return c.json(await deps.charts.coin(mint, tf), 200, { "cache-control": `public, max-age=${tf === "1d" ? 300 : 3600}` });
  });

  /** The basket as an index (start = 100) of its coins' weighted closes, with SOL for comparison. ?tf=7d|30d. */
  app.get("/chart/basket/:categoryId", async (c) => {
    if (!deps.charts) return c.json({ error: "charts are off on this server" }, 501);
    const tf = c.req.query("tf") ?? "7d";
    if (!isBasketTf(tf)) return c.json({ error: "tf must be 7d or 30d" }, 400);
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const id = c.req.param("categoryId");
    const basket = s.baskets[id];
    if (!basket || basket.status !== "ok") return c.json({ error: "This theme has no orbit right now." }, 404);
    const busy = limited(chartLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    const coins = basket.tokens.map((t) => ({ symbol: t.symbol, mint: t.mint, weight: t.weight }));
    return c.json(await deps.charts.basket(id, basket.category.name, coins, tf), 200, { "cache-control": "public, max-age=3600" });
  });

  /**
   * Every CoinGecko coin matching ?q= (2-50 chars), on any chain, by market cap rank, 25 a page (?page=, from 1).
   * Coins with a Solana address have `mint`; the others are price and chart only.
   */
  app.get("/search", async (c) => {
    if (!deps.coins) return c.json({ error: "search is off on this server" }, 501);
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2 || q.length > 50) return c.json({ error: "q must be 2-50 characters" }, 400);
    const page = Number(c.req.query("page") ?? "1");
    if (!Number.isInteger(page) || page < 1 || page > 20) return c.json({ error: "page must be 1-20" }, 400);
    const busy = limited(searchLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    try {
      const r = await deps.coins.search(q, page);
      return c.json(r, 200, { "cache-control": `public, max-age=${r.stale ? 30 : 600}` });
    } catch (e) {
      if (e instanceof SearchBusyError) return c.json({ error: e.message, code: "search_busy" }, 503, { "Retry-After": "10" });
      throw e;
    }
  });

  /**
   * A coin's own colour, picked from its CoinGecko logo (?image=, a coin-images.coingecko.com URL): { color:
   * "#rrggbb" } or { color: null } (no clear colour, or not a PNG). Cached 30 days here and on the phone.
   */
  const colorLimit = new IpRateLimit(config.publicLimits.colorsPerMinute);
  app.get("/coin-color", async (c) => {
    if (!deps.colors) return c.json({ error: "coin colours are off on this server" }, 501);
    const image = c.req.query("image") ?? "";
    if (!isCoinImageUrl(image)) return c.json({ error: "image must be a CoinGecko logo URL" }, 400);
    const busy = limited(colorLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    try {
      return c.json({ color: await deps.colors.color(image) }, 200, { "cache-control": "public, max-age=2592000, immutable" });
    } catch {
      return c.json({ color: null }, 200, { "cache-control": "no-store" });
    }
  });

  /** Price chart of any CoinGecko coin: ?range=1d|7d|1m|3m|1y (default 1d), ?kind=line|candles (default line). */
  app.get("/chart/price/:id", async (c) => {
    if (!deps.prices) return c.json({ error: "charts are off on this server" }, 501);
    const id = c.req.param("id");
    const range = c.req.query("range") ?? "1d";
    const kind = c.req.query("kind") ?? "line";
    if (!COIN_ID.test(id)) return c.json({ error: "not a CoinGecko coin id" }, 400);
    if (!isPriceRange(range)) return c.json({ error: "range must be 1d, 7d, 1m, 3m or 1y" }, 400);
    if (!isPriceKind(kind)) return c.json({ error: "kind must be line or candles" }, 400);
    const busy = limited(chartLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    const r = await deps.prices.chart(id, range, kind);
    // A failed load ("busy") is not cached by phones either.
    const maxAge = r.stats ? PRICE_RANGES[range].ttlSec : 0;
    return c.json(r, 200, { "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store" });
  });

  /**
   * Latest headlines about a theme's coins (snapshot basket), newest first, and the week's story count.
   * { available: false } when news is off or the API key has no /news access: the app hides the section.
   */
  const newsLimit = new IpRateLimit(config.publicLimits.chartsPerMinute);
  app.get("/news/:categoryId", async (c) => {
    const id = c.req.param("categoryId");
    const off = { categoryId: id, weekCount: 0, items: [], available: false };
    if (!deps.news) return c.json(off, 200, { "cache-control": "no-store" });
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const basket = s.baskets[id];
    if (!basket) return c.json({ error: `${id} is not a theme in the current snapshot` }, 404);
    const busy = limited(newsLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    const r = await deps.news.theme(id, basket.tokens.map((t) => t.coinId));
    return c.json(r, 200, { "cache-control": r.available ? "public, max-age=900" : "no-store" });
  });

  /** One coin: price, changes, market value, volume, and the basket safety gates run on it. */
  app.get("/coin/:id", async (c) => {
    if (!deps.coins) return c.json({ error: "coin checks are off on this server" }, 501);
    const id = c.req.param("id");
    if (!COIN_ID.test(id)) return c.json({ error: "not a CoinGecko coin id" }, 400);
    const busy = limited(coinLimit, (n) => c.req.header(n));
    if (busy) return c.json(busy, 429);
    try {
      return c.json(await deps.coins.check(id, snapshots.current), 200, { "cache-control": "public, max-age=300" });
    } catch (e) {
      if (e instanceof CoinNotFoundError) return c.json({ error: e.message }, 404);
      throw e;
    }
  });

  // --- Devnet demo mode: play money on devnet, same mainnet selection (src/demo/devnet.ts) ---
  const demoBuildLimit = new IpRateLimit(config.demo.buildsPerIpPerMinute);
  const faucetWalletLimit = new IpRateLimit(config.demo.faucetPerWalletPerHour, 3_600_000);
  const faucetIpLimit = new IpRateLimit(config.demo.faucetPerIpPerHour, 3_600_000);
  const demoOff = { error: "demo mode is not enabled on this server (DEVNET_TREASURY_SECRET is not set)", code: "demo_disabled" };
  const tooMany = (wait: number) => new DemoError(429, `too many requests; try again in ${wait < 120 ? `${wait}s` : `${Math.ceil(wait / 60)} min`}`, { retryAfter: wait });

  app.get("/demo/info", async (c) => (deps.demo ? c.json(await deps.demo.info()) : c.json(demoOff, 501)));

  /** Body: { userPublicKey }. Sends the wallet `faucetUsdc` demo USDC (rate-limited per wallet and per IP). */
  app.post("/demo/faucet", async (c) => {
    if (!deps.demo) return c.json(demoOff, 501);
    const body = (await c.req.json().catch(() => null)) as { userPublicKey?: unknown } | null;
    const owner = demoAddress(body?.userPublicKey);
    const ipWait = faucetIpLimit.take(clientIp((n) => c.req.header(n)));
    if (ipWait) throw tooMany(ipWait);
    const walletWait = faucetWalletLimit.take(owner);
    if (walletWait) throw tooMany(walletWait);
    // Seeker perk: a Seeker Genesis Token holder (checked on mainnet) gets more.
    const seeker = (await deps.identity?.get(owner))?.seeker ?? false;
    const r = await deps.demo.faucet(owner, seeker ? config.demo.seekerFaucetUsdc : config.demo.faucetUsdc);
    return c.json({ ...r, seeker });
  });

  /**
   * Body: { userPublicKey, categoryId, amountUsd }. ONE devnet transaction: the user pays demo USDC, the
   * treasury mints the basket's mock coins (amounts from real Jupiter mainnet quotes). Treasury-signed;
   * the wallet adds the user's signature and sends it.
   */
  app.post("/demo/swap/build", async (c) => {
    if (!deps.demo) return c.json(demoOff, 501);
    const wait = demoBuildLimit.take(clientIp((n) => c.req.header(n)));
    if (wait) throw tooMany(wait);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const userPublicKey = demoAddress(body?.userPublicKey);
    const amountUsd = typeof body?.amountUsd === "number" ? body.amountUsd : Number.NaN;
    if (!Number.isFinite(amountUsd) || amountUsd < config.swap.minAmountUsd || amountUsd > config.swap.maxAmountUsd) {
      throw new DemoError(400, `amountUsd must be between $${config.swap.minAmountUsd} and $${config.swap.maxAmountUsd}`);
    }
    const categoryId = typeof body?.categoryId === "string" ? body.categoryId : "";
    if (!categoryId) throw new DemoError(400, "categoryId is required");
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const basket = s.baskets[categoryId];
    if (!basket || !s.narratives.narratives.some((n) => n.id === categoryId)) throw new DemoError(404, `${categoryId} is not a buyable theme in the current snapshot`);
    return c.json(await deps.demo.buildBuy(basket, s.updatedAt, { userPublicKey, categoryId, amountUsd }));
  });

  /** Body: { signatures: string[] } (max 20). Devnet confirmation status of each. */
  app.post("/demo/swap/status", async (c) => {
    if (!deps.demo) return c.json(demoOff, 501);
    const body = (await c.req.json().catch(() => null)) as { signatures?: unknown } | null;
    const sigs = body?.signatures;
    if (!Array.isArray(sigs) || sigs.length === 0 || sigs.length > 20 || !sigs.every((x) => typeof x === "string" && SIGNATURES.test(x))) {
      return c.json({ error: "signatures must be 1-20 base58 transaction signatures" }, 400);
    }
    const statuses = await deps.demo.statuses(sigs as string[]);
    return c.json({ cluster: "devnet", statuses: statuses.map((x) => ({ ...x, state: toState(x) })) });
  });

  /**
   * Guardian: body { categoryIds, mints } (mainnet mints of coins held). For each coin, its price and
   * whether it still passes every safety check in the latest snapshot (with plain reasons if not); for each
   * theme, its trend and whether it's still buyable.
   */
  app.post("/demo/check", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { categoryIds?: unknown; mints?: unknown } | null;
    const ids = body?.categoryIds ?? [];
    const mints = body?.mints ?? [];
    const okList = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 100);
    if (!okList(ids, 50) || !okList(mints, 200)) throw new DemoError(400, "categoryIds and mints must be lists of ids");
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const index = coinIndex(s);
    return c.json({
      snapshotUpdatedAt: s.updatedAt,
      coins: Object.fromEntries((mints as string[]).map((m) => [m, index.get(m) ?? null])),
      themes: Object.fromEntries((ids as string[]).map((id) => [id, themeStatus(s, id)])),
    });
  });

  /**
   * Body: { userPublicKey, coins: [{ mainnetMint, amountRaw }] } (1-10). ONE devnet transaction selling those
   * demo coins back for demo USDC at live Jupiter mainnet quotes; treasury-signed, the wallet signs and sends.
   */
  app.post("/demo/cashout/build", async (c) => {
    if (!deps.demo) return c.json(demoOff, 501);
    const wait = demoBuildLimit.take(clientIp((n) => c.req.header(n)));
    if (wait) throw tooMany(wait);
    const body = (await c.req.json().catch(() => null)) as { userPublicKey?: unknown; coins?: unknown } | null;
    const userPublicKey = demoAddress(body?.userPublicKey);
    const coins = body?.coins;
    if (
      !Array.isArray(coins) ||
      coins.length === 0 ||
      coins.length > 10 ||
      !coins.every((x) => x && typeof x.mainnetMint === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x.mainnetMint) && typeof x.amountRaw === "string" && /^\d{1,30}$/.test(x.amountRaw))
    ) {
      throw new DemoError(400, "coins must be 1-10 entries of { mainnetMint, amountRaw }");
    }
    const s = snapshots.current;
    const index = s ? coinIndex(s) : new Map();
    return c.json(await deps.demo.buildCashOut({ userPublicKey, coins: coins as { mainnetMint: string; amountRaw: string }[] }, (m) => index.get(m) ?? null));
  });

  /** The wallet's demo coins on devnet, valued at real mainnet prices (latest snapshot). */
  app.get("/demo/portfolio/:owner", async (c) => {
    if (!deps.demo) return c.json(demoOff, 501);
    const owner = demoAddress(c.req.param("owner"));
    const s = snapshots.current;
    const themesOf = (mint: string) =>
      s ? s.narratives.narratives.filter((n) => s.baskets[n.id]?.tokens.some((t) => t.mint === mint)).map((n) => ({ id: n.id, name: n.name })) : [];
    const coins: CoinInfo[] = s
      ? [...coinIndex(s).values()].map((x) => ({ coinId: x.coinId, symbol: x.symbol, name: x.name, mint: x.mint, priceUsd: x.priceUsd ?? 0, decimals: x.decimals }))
      : [];
    return c.json({ snapshotUpdatedAt: s?.updatedAt ?? null, ...(await deps.demo.portfolio(owner, coins, themesOf)) });
  });

  app.onError((err, c) => {
    if (err instanceof DemoError) {
      const retry = err.status === 429 && typeof err.details?.retryAfter === "number" ? { "Retry-After": String(err.details.retryAfter) } : undefined;
      return c.json({ error: err.message, ...(err.details ?? {}) }, err.status, retry);
    }
    if (err instanceof SwapRequestError) return c.json({ error: err.message, ...(err.details ?? {}) }, err.status);
    if (err instanceof UnknownCategoryError) return c.json({ error: err.message }, 404);
    if (err instanceof HttpError) return c.json({ error: "upstream API error", status: err.status, detail: err.message }, 502);
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}

/**
 * The theme list as the app draws it (GET /narratives?lite=1): only the fields the cards use, each buyable theme
 * with its precomputed sparkline. Heavy per-theme details (coins' checks, charts, holders) stay on GET /baskets/:id.
 */
export function liteList(s: Snapshot, all = false) {
  const theme = (n: NarrativeSummary) => ({
    id: n.id,
    name: n.name,
    flag: n.flag,
    solanaTokenCount: n.solanaTokenCount,
    categoryMarketCapUsd: n.categoryMarketCapUsd ?? n.solanaMarketCapUsd,
    heat: { label: n.heat.label, score: n.heat.score, temperature: n.heat.temperature, relativeStrength: n.heat.relativeStrength },
    staying: n.staying ? { kind: n.staying.kind, label: n.staying.label } : undefined,
    gates: { passed: n.gates.passed, failed: n.gates.failed, topFailureReasons: n.gates.topFailureReasons },
    ...(n.basket ? { basket: { tokens: n.basket.tokens } } : {}),
    ...(n.riskometer ? { riskometer: n.riskometer } : {}),
    ...(n.basketExitCost != null ? { basketExitCost: n.basketExitCost } : {}),
    ...(n.small ? { small: true } : {}),
    ...(n.passingTokens ? { passingTokens: n.passingTokens, needed: n.needed } : {}),
    ...(s.sparks?.[n.id] ? { spark: s.sparks[n.id] } : {}),
  });
  const list = all ? s.narratives.narratives : s.narratives.narratives.filter((x) => !x.duplicate_of);
  return {
    updatedAt: s.updatedAt,
    universeUpdatedAt: s.universeUpdatedAt,
    basketUsd: s.basketUsd,
    narratives: list.map(theme),
    watchlist: s.narratives.watchlist.map(theme),
  };
}
