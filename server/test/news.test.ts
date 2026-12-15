import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { type CgNewsItem, mergeNews, NewsService } from "../src/engine/news.js";
import type { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const item = (title: string, url: string, daysAgo: number, over: Partial<CgNewsItem> = {}): CgNewsItem => ({
  title,
  url,
  posted_at: new Date(NOW - daysAgo * 86_400_000).toISOString(),
  source_name: "Desk",
  type: "news",
  ...over,
});

describe("theme news", () => {
  it("merges coins' news newest first, de-duplicates shared stories and counts this week's", () => {
    const r = mergeNews(
      "ai",
      [
        { coinId: "a", items: [item("A up", "https://x.com/a", 1), item("Both", "https://x.com/both?utm=1", 2), item("Old", "https://x.com/old", 9)] },
        { coinId: "b", items: [item("Both", "https://x.com/both", 2), item("B new", "https://y.com/b", 0.1, { source_name: "" })] },
      ],
      NOW,
    );
    expect(r.items.map((n) => n.title)).toEqual(["B new", "A up", "Both", "Old"]);
    expect(r.items.find((n) => n.title === "Both")!.coinIds).toEqual(["a", "b"]);
    expect(r.items[0]!.source).toBe("y.com"); // no source name: the site
    expect(r.weekCount).toBe(3);
    expect(r.available).toBe(true);
  });

  it("drops items it can't show or open safely", () => {
    const r = mergeNews(
      "ai",
      [{ coinId: "a", items: [item("", "https://x.com/1", 1), item("JS", "javascript:alert(1)", 1), item("Bad date", "https://x.com/2", 1, { posted_at: "soon" }), item("Ok", "https://x.com/3", 1, { image: "data:x" })] }],
      NOW,
    );
    expect(r.items.map((n) => n.title)).toEqual(["Ok"]);
    expect(r.items[0]!.image).toBeNull();
  });

  it("is unavailable when no coin's news loads (no /news on the key's plan), partial otherwise", async () => {
    const down = new NewsService({ coinNews: async () => Promise.reject(new Error("403")) }, () => NOW);
    expect(await down.theme("ai", ["a", "b"])).toEqual({ categoryId: "ai", weekCount: 0, items: [], available: false });
    const half = new NewsService({ coinNews: async (id) => (id === "a" ? [item("A", "https://x.com/a", 1)] : Promise.reject(new Error("x"))) }, () => NOW);
    expect((await half.theme("ai", ["a", "b"])).items.map((n) => n.title)).toEqual(["A"]);
  });
});

describe("GET /news/:categoryId", () => {
  const d = fixtureDeps("solana-meme-coins");
  const snap = { current: { updatedAt: "", baskets: { ai: { tokens: [{ coinId: "a" }, { coinId: "b" }] } } } } as unknown as SnapshotService;

  it("returns the theme's headlines with a cache header", async () => {
    const asked: string[] = [];
    const news = new NewsService({ coinNews: async (id) => (asked.push(id), [item(`${id} story`, `https://x.com/${id}`, 1)]) }, () => NOW);
    const r = await createApp({ ...d, news }, snap).request("/news/ai");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=900");
    const body = (await r.json()) as { weekCount: number; items: { title: string }[] };
    expect(asked).toEqual(["a", "b"]);
    expect(body.weekCount).toBe(2);
    expect((await createApp({ ...d, news }, snap).request("/news/nope")).status).toBe(404);
  });

  it("says unavailable (not an error) when news is off", async () => {
    const r = await createApp(d, snap).request("/news/ai");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ available: false, items: [] });
  });
});
