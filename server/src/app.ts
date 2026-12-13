import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import type { Deps } from "./context.js";
import { buildBasket } from "./engine/basket.js";
import { UnknownCategoryError } from "./engine/universe.js";
import { HttpError } from "./lib/http.js";
import type { SnapshotService } from "./snapshot.js";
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
  app.use("*", cors({ origin: opts.corsOrigin ?? "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));
  const buildLimit = new IpRateLimit(config.swap.buildsPerIpPerMinute);
  // Behind Render's proxy the client IP is the first x-forwarded-for entry.
  const clientIp = (h: (n: string) => string | undefined) => h("x-forwarded-for")?.split(",")[0]?.trim() || h("x-real-ip") || "local";

  const warmingUp = { error: "warming up: the first snapshot is still being built", status: "warming_up" };

  // The app's icon, named in the identity the app shows wallets when it asks for authorization
  // (Mobile Wallet Adapter resolves the icon relative to the identity URI, this server).
  app.get("/icon.png", (c) => c.body(APP_ICON, 200, { "content-type": "image/png", "cache-control": "public, max-age=86400" }));

  app.get("/health", (c) => c.json({ status: "ok", time: new Date().toISOString(), snapshotUpdatedAt: snapshots.current?.updatedAt ?? null }));

  // Served from the snapshot. Duplicate themes (duplicate_of set) are hidden unless ?all=1.
  app.get("/narratives", (c) => {
    const s = snapshots.current;
    if (!s) return c.json(warmingUp, 503, { "Retry-After": "60" });
    const all = c.req.query("all") === "1";
    const n = s.narratives;
    return c.json({
      updatedAt: s.updatedAt,
      universeUpdatedAt: s.universeUpdatedAt,
      basketUsd: s.basketUsd,
      ...n,
      narratives: all ? n.narratives : n.narratives.filter((x) => !x.duplicate_of),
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
    return c.json({ error: `${id} is not a basketable theme in the current snapshot`, updatedAt: s.updatedAt }, 404);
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
    if (!Array.isArray(sigs) || sigs.length === 0 || sigs.length > 20 || !sigs.every((x) => typeof x === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(x))) {
      return c.json({ error: "signatures must be 1-20 base58 transaction signatures" }, 400);
    }
    const statuses = await deps.swap.chain.signatureStatuses(sigs as string[]);
    return c.json({
      statuses: statuses.map((x) => ({
        ...x,
        state: x.err ? "failed" : x.confirmationStatus === "confirmed" || x.confirmationStatus === "finalized" ? "confirmed" : x.confirmationStatus ? "pending" : "not_found",
      })),
    });
  });

  app.onError((err, c) => {
    if (err instanceof SwapRequestError) return c.json({ error: err.message, ...(err.details ?? {}) }, err.status);
    if (err instanceof UnknownCategoryError) return c.json({ error: err.message }, 404);
    if (err instanceof HttpError) return c.json({ error: "upstream API error", status: err.status, detail: err.message }, 502);
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
