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

  app.get("/narratives", async (c) => {
    const r = await listNarratives(deps.src);
    return c.json({
      marketChange7d: r.marketChange7d,
      categoriesScanned: r.categoriesScanned,
      eligibleCount: r.narratives.length,
      narratives: r.narratives,
    });
  });

  app.get("/baskets/:categoryId", async (c) => {
    const sizeParam = c.req.query("size");
    const size = sizeParam === undefined ? config.exitTest.defaultBasketUsd : Number(sizeParam);
    if (!Number.isFinite(size) || size <= 0 || size > 10_000_000) {
      return c.json({ error: "size must be a positive number of USD (max 10,000,000)" }, 400);
    }
    const basket = await buildBasket(deps.src, deps.jup, c.req.param("categoryId"), size);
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
