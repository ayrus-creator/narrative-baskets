import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import type { Deps } from "./context.js";
import { buildBasket } from "./engine/basket.js";
import { UnknownCategoryError } from "./engine/universe.js";
import { HttpError } from "./lib/http.js";
import type { SnapshotService } from "./snapshot.js";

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
  app.use("*", cors({ origin: opts.corsOrigin ?? "*", allowMethods: ["GET", "OPTIONS"] }));

  const warmingUp = { error: "warming up: the first snapshot is still being built", status: "warming_up" };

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

  app.onError((err, c) => {
    if (err instanceof UnknownCategoryError) return c.json({ error: err.message }, 404);
    if (err instanceof HttpError) return c.json({ error: "upstream API error", status: err.status, detail: err.message }, 502);
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
