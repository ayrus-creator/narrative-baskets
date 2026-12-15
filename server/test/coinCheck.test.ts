import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CgMarket, CoinLookupSource, QuoteSource } from "../src/clients/types.js";
import { config } from "../src/config.js";
import { CoinNotFoundError, CoinService, NOT_ON_SOLANA, SEARCH_PAGE, SearchBusyError, matchScore, themesHolding } from "../src/engine/coinCheck.js";
import { HttpError } from "../src/lib/http.js";
import type { Snapshot, SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";
import { market } from "./helpers.js";

/** Recorded CoinGecko and chain responses (solana-meme-coins); Jupiter is stubbed for the $100 quote. */
const d = fixtureDeps("solana-meme-coins");
const now = Date.parse(d.fx.recordedAt);
const recorded = await d.src.categoryMarkets("solana-meme-coins", 1);
const BITCOIN = market({ id: "bitcoin", symbol: "btc", name: "Bitcoin", current_price: 90_000 });

function lookup() {
  const calls: string[] = [];
  const src: CoinLookupSource = {
    search: async (q) => {
      calls.push(`search:${q}`);
      return {
        coins: [
          { id: "dogwifcoin", name: "dogwifhat", symbol: "wif", market_cap_rank: 90, thumb: "https://img/wif.png", large: null },
          { id: "bitcoin", name: "Bitcoin", symbol: "btc", market_cap_rank: 1, thumb: null, large: null },
        ],
      };
    },
    marketsByIds: async (ids) => {
      calls.push(`markets:${ids.join(",")}`);
      return [...recorded, BITCOIN].filter((m: CgMarket) => ids.includes(m.id));
    },
  };
  return { src, calls };
}

const jup = (impact: string): QuoteSource => ({
  quote: async () => ({ inputMint: "", inAmount: "1", outputMint: config.usdcMint, outAmount: "99500000", otherAmountThreshold: "0", swapMode: "ExactIn", slippageBps: 50, priceImpactPct: impact, routePlan: [{ swapInfo: { ammKey: "k", label: "Orca" }, percent: 100 }] }),
});

const snapshot = {
  updatedAt: d.fx.recordedAt,
  narratives: { narratives: [{ id: "solana-meme-coins", name: "Solana Meme" }, { id: "dup", name: "Dup", duplicate_of: "solana-meme-coins" }], watchlist: [] },
  baskets: {
    "solana-meme-coins": { status: "ok", tokens: [{ coinId: "dogwifcoin" }] },
    dup: { status: "ok", tokens: [{ coinId: "dogwifcoin" }] },
  },
} as unknown as Snapshot;

describe("CoinService", () => {
  it("search finds coins on every chain, ordered by market cap rank, with logos and prices; cached", async () => {
    const l = lookup();
    const s = new CoinService(l.src, d.src, jup("0.001"), d.rpc, () => now);
    const page = await s.search(" WIF ");
    const hits = page.results;
    // Bitcoin (rank 1) before dogwifhat (rank 90), then the /coins/list matches CoinGecko's top 25 left out.
    expect(hits.slice(0, 2).map((h) => [h.symbol, h.onSolana, h.marketCapRank])).toEqual([
      ["BTC", false, 1],
      ["WIF", true, 90],
    ]);
    expect(hits.map((h) => h.id)).toEqual(expect.arrayContaining(["catwifhat-2", "dogwifjob", "milady-wif-hat"]));
    expect(new Set(hits.map((h) => h.id)).size).toBe(hits.length);
    expect(page).toMatchObject({ query: "wif", page: 1, perPage: SEARCH_PAGE, total: hits.length, hasMore: false });
    expect(hits[1]).toMatchObject({ mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", thumb: "https://img/wif.png" });
    expect(hits[1]!.priceUsd).toBeGreaterThan(0);
    expect(hits[0]!.priceUsd).toBe(90_000);
    // Ranked coins come before unranked ones.
    const ranks = hits.map((h) => h.marketCapRank ?? Infinity);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    // One /coins/markets call prices every match; a second search is served from the cache.
    expect(l.calls.filter((c) => c.startsWith("markets"))).toHaveLength(1);
    await s.search("wif");
    expect(l.calls.filter((c) => c.startsWith("search"))).toEqual(["search:wif"]);
  });

  it("search pages through many matches, 25 at a time", async () => {
    const coins = Array.from({ length: 30 }, (_, i) => ({ id: `zzq-${i}`, name: `Zzq ${i}`, symbol: `zq${i}`, market_cap_rank: 30 - i, thumb: null, large: null }));
    const src: CoinLookupSource = { search: async () => ({ coins }), marketsByIds: async () => [] };
    const s = new CoinService(src, d.src, jup("0.001"), d.rpc, () => now);
    const p1 = await s.search("zzq", 1);
    expect(p1.results).toHaveLength(SEARCH_PAGE);
    expect(p1).toMatchObject({ total: 30, hasMore: true });
    expect(p1.results[0]!.marketCapRank).toBe(1);
    const p2 = await s.search("zzq", 2);
    expect(p2.results.map((h) => h.marketCapRank)).toEqual([26, 27, 28, 29, 30]);
    expect(p2.hasMore).toBe(false);
  });

  it("search serves the last good results while CoinGecko rate-limits, and says busy when it has none", async () => {
    let fail = false;
    let t = now;
    const base = lookup().src;
    const src: CoinLookupSource = {
      search: async (q) => {
        if (fail) throw new HttpError(429, "https://cg/search", "rate limited");
        return base.search(q);
      },
      marketsByIds: base.marketsByIds,
    };
    const s = new CoinService(src, d.src, jup("0.001"), d.rpc, () => t);
    const fresh = await s.search("wif");
    fail = true;
    t += (config.cacheTtlSec.search + 1) * 1000; // the 10-minute cache has expired
    const stale = await s.search("wif");
    expect(stale.stale).toBe(true);
    expect(stale.results).toEqual(fresh.results);
    await expect(s.search("bonk")).rejects.toBeInstanceOf(SearchBusyError);
  });

  it("matches coin list entries by symbol, name start, name word and contains", () => {
    const c = (symbol: string, name: string, id = name.toLowerCase()) => ({ id, symbol, name });
    expect(matchScore(c("wif", "dogwifhat"), "wif")).toBe(0);
    expect(matchScore(c("wifout", "X"), "wif")).toBe(1);
    expect(matchScore(c("x", "Wifey Coin"), "wif")).toBe(2);
    expect(matchScore(c("x", "Cat Wif Sword"), "wif")).toBe(3);
    expect(matchScore(c("x", "catwifhat"), "wif")).toBe(4);
    expect(matchScore(c("x", "Bonk"), "wif")).toBeNull();
  });

  it("runs every gate and the $100 exit quote on a basket coin: Basket-safe, found in its theme", async () => {
    const s = new CoinService(lookup().src, d.src, jup("0.001"), d.rpc, () => now);
    const r = await s.check("dogwifcoin", snapshot);
    expect(r.onSolana).toBe(true);
    expect(r.verdict?.basketSafe).toBe(true);
    expect(r.verdict?.title).toBe("Orbit-safe");
    const ids = r.verdict!.checks.map((c) => c.id);
    for (const id of ["asset_type", "volume_24h", "fdv_mcap", "authorities", "honeypot", "liquidity", "wash_trading", "pool_age", "holders", "exit_impact"]) expect(ids).toContain(id);
    for (const c of r.verdict!.checks) expect(c.plain.length).toBeGreaterThan(10);
    expect(r.themes).toEqual([{ id: "solana-meme-coins", name: "Solana Meme" }]);
    expect(r.change.h24).not.toBeUndefined();
  });

  it("fails a coin with plain reasons (BONK: small best pool; a costly exit)", async () => {
    const s = new CoinService(lookup().src, d.src, jup("0.05"), d.rpc, () => now);
    const r = await s.check("bonk", snapshot);
    expect(r.verdict?.basketSafe).toBe(false);
    expect(r.verdict?.title).toBe("Can't hold orbit");
    const failed = r.verdict!.checks.filter((c) => c.status === "fail");
    expect(failed.map((c) => c.id)).toEqual(expect.arrayContaining(["liquidity", "exit_impact"]));
    expect(failed.find((c) => c.id === "liquidity")!.plain).toMatch(/biggest trading pool holds only/);
    expect(r.verdict!.summary).toMatch(/checks don't pass/);
    expect(r.themes).toEqual([]);
  });

  it("doesn't check coins that aren't on Solana, and reports unknown coins", async () => {
    const s = new CoinService(lookup().src, d.src, jup("0.001"), d.rpc, () => now);
    const btc = await s.check("bitcoin", null);
    // Any CoinGecko coin opens: price data only, with a calm note instead of the orbit verdict.
    expect(btc).toMatchObject({ onSolana: false, verdict: null, priceUsd: 90_000, message: NOT_ON_SOLANA });
    expect(NOT_ON_SOLANA).toBe("Not on Solana, so it can't join an orbit. Price and chart only.");
    await expect(s.check("no-such-coin", null)).rejects.toBeInstanceOf(CoinNotFoundError);
  });

  it("lists only buyable, non-duplicate themes", () => {
    expect(themesHolding(snapshot, "dogwifcoin")).toEqual([{ id: "solana-meme-coins", name: "Solana Meme" }]);
  });
});

describe("GET /search and /coin/:id", () => {
  const app = createApp({ ...d, coins: new CoinService(lookup().src, d.src, jup("0.001"), d.rpc, () => now) }, { current: snapshot } as SnapshotService);

  it("validates the query and returns results", async () => {
    expect((await app.request("/search?q=a")).status).toBe(400);
    const r = await app.request("/search?q=wif");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=600");
    const body = (await r.json()) as { results: { symbol: string }[]; page: number; hasMore: boolean };
    expect(body.results[0]!.symbol).toBe("BTC");
    expect(body.results.length).toBeGreaterThan(2);
    expect(body).toMatchObject({ page: 1, hasMore: false });
    expect((await app.request("/search?q=wif&page=2")).status).toBe(200);
    expect((await app.request("/search?q=wif&page=0")).status).toBe(400);
    expect((await app.request("/search?q=wif&page=x")).status).toBe(400);
  });

  it("answers 503 with Retry-After when CoinGecko is busy and nothing is cached", async () => {
    const busy: CoinLookupSource = {
      search: async () => {
        throw new HttpError(429, "https://cg/search", "rate limited");
      },
      marketsByIds: async () => [],
    };
    const a = createApp({ ...d, coins: new CoinService(busy, d.src, jup("0.001"), d.rpc, () => now) }, { current: snapshot } as SnapshotService);
    const r = await a.request("/search?q=wif");
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("10");
    expect(await r.json()).toMatchObject({ code: "search_busy", error: expect.stringMatching(/busy/) });
  });

  it("returns a verdict, 404 for unknown coins and 400 for bad ids", async () => {
    const r = await app.request("/coin/dogwifcoin");
    expect(r.status).toBe(200);
    expect(((await r.json()) as { verdict: { basketSafe: boolean } }).verdict.basketSafe).toBe(true);
    expect((await app.request("/coin/no-such-coin")).status).toBe(404);
    expect((await app.request("/coin/%20bad%20id")).status).toBe(400);
  });

  it("rate-limits coin checks per IP", async () => {
    const limited = createApp({ ...d, coins: new CoinService(lookup().src, d.src, jup("0.001"), d.rpc, () => now) }, { current: snapshot } as SnapshotService);
    const statuses: number[] = [];
    for (let i = 0; i <= config.publicLimits.coinChecksPerMinute; i++) statuses.push((await limited.request("/coin/bitcoin", { headers: { "x-forwarded-for": "1.2.3.4" } })).status);
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.slice(0, -1).every((s) => s === 200)).toBe(true);
  });

  it("answers 501 when search is off", async () => {
    expect((await createApp(d, { current: snapshot } as SnapshotService).request("/search?q=wif")).status).toBe(501);
  });
});
