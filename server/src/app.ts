import { Hono } from "hono";
import { config } from "./config.js";
import type { Deps } from "./context.js";
import { buildBasket } from "./engine/basket.js";
import { listNarratives } from "./engine/narratives.js";
import { UnknownCategoryError } from "./engine/universe.js";
import { HttpError } from "./lib/http.js";

export function createApp(deps: Deps) {
  const app = new Hono();

  app.get("/health", (c) => c.json({ status: "ok", time: new Date().toISOString() }));

  // Duplicate themes (duplicate_of set) are hidden unless ?all=1.
  app.get("/narratives", async (c) => {
    const r = await listNarratives(deps.src, { chain: deps.rpc });
    const all = c.req.query("all") === "1";
    return c.json(all ? r : { ...r, narratives: r.narratives.filter((n) => !n.duplicate_of) });
  });

  app.get("/baskets/:categoryId", async (c) => {
    const sizeParam = c.req.query("size");
    const size = sizeParam === undefined ? config.exitTest.defaultBasketUsd : Number(sizeParam);
    if (!Number.isFinite(size) || size <= 0 || size > 10_000_000) {
      return c.json({ error: "size must be a positive number of USD (max 10,000,000)" }, 400);
    }
    const basket = await buildBasket(deps.src, deps.jup, c.req.param("categoryId"), size, Date.now(), deps.rpc);
    return c.json(basket, basket.status === "ineligible" ? 422 : 200);
  });

  app.onError((err, c) => {
    if (err instanceof UnknownCategoryError) return c.json({ error: err.message }, 404);
    if (err instanceof HttpError) return c.json({ error: "upstream API error", status: err.status, detail: err.message }, 502);
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
