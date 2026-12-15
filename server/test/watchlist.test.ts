import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { QuoteSource } from "../src/clients/types.js";
import { type NarrativeSummary, gateSummary, onWatchlist } from "../src/engine/narratives.js";
import { SnapshotService, dedupeForming } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

/** Jupiter answering only the kept mints (recorded quotes cover only the original position sizes). */
function onlyRoutes(keep: Set<string>): QuoteSource {
  return {
    quote: async (inMint, outMint, amount) => {
      if (!keep.has(inMint)) throw new Error("HTTP 400: no route");
      return {
        inputMint: inMint, inAmount: amount.toString(), outputMint: outMint, outAmount: "1000000", otherAmountThreshold: "990000",
        swapMode: "ExactIn", slippageBps: 50, priceImpactPct: "0.001", routePlan: [{ swapInfo: { ammKey: "x", label: "Test" }, percent: 100 }],
      };
    },
  };
}

describe("watchlist", () => {
  it("Forming planets have 1-2 safe coins (an orbit needs 3)", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => onWatchlist(n))).toEqual([false, true, true, false, false, false]);
  });

  it("one Forming planet per set of safe coins: the most specific theme, then the hottest", () => {
    const f = (id: string, passingTokens: string[], solanaTokenCount: number, score: number) =>
      ({ id, passingTokens, solanaTokenCount, heat: { score } }) as unknown as NarrativeSummary;
    const out = dedupeForming([f("dex", ["JUP"], 30, 0.5), f("jup-eco", ["JUP"], 5, 0.2), f("cats", ["MEW", "POPCAT"], 8, 0.4), f("cats2", ["POPCAT", "MEW"], 8, 0.6)]);
    expect(out.map((n) => n.id)).toEqual(["jup-eco", "cats2"]);
  });

  it("gives failure reasons in plain English", () => {
    const g = gateSummary([
      { passed: false, checks: [{ id: "volume_24h", name: "v", status: "fail" }], metrics: {} },
      { passed: false, checks: [{ id: "volume_24h", name: "v", status: "fail" }], metrics: {} },
      { passed: false, checks: [{ id: "holders", name: "h", status: "fail" }], metrics: {} },
    ] as never);
    expect(g.topFailureReasons.map((r) => r.plain)).toEqual(["2 coins trade too little each day.", "1 coin is owned mostly by its top 10 holders."]);
  });

  it("a theme whose exit tests leave 3 coins is a Small orbit: same checks, 40% per coin at most", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const now = Date.parse(d.fx.recordedAt);
    const first = await new SnapshotService(d, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "a.json"), log: () => {} }).refresh(now);
    const keep = new Set(first.baskets["solana-meme-coins"]!.tokens.slice(0, 3).map((t) => t.mint));
    const snap = await new SnapshotService({ ...d, jup: onlyRoutes(keep) }, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "b.json"), log: () => {} }).refresh(now);
    const n = snap.narratives.narratives.find((x) => x.id === "solana-meme-coins")!;
    expect(n).toMatchObject({ flag: "basketable", small: true });
    const b = snap.baskets["solana-meme-coins"]!;
    expect(b.tokens).toHaveLength(3);
    for (const t of b.tokens) expect(t.weight).toBeLessThanOrEqual(0.4 + 1e-9);
    expect(b.tokens.reduce((s, t) => s + t.weight, 0) + b.unallocatedWeight).toBeCloseTo(1, 6);
    // The full theme (4+ coins) is not small.
    expect(first.narratives.narratives.find((x) => x.id === "solana-meme-coins")?.small).toBe(false);
  });

  it("reuses the last category scan after a restart instead of rescanning", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const now = Date.parse(d.fx.recordedAt);
    const file = join(mkdtempSync(join(tmpdir(), "nb-w-")), "s.json");
    await new SnapshotService(d, { file, log: () => {} }).refresh(now);
    const logs: string[] = [];
    const again = new SnapshotService(d, { file, log: (m) => logs.push(m) });
    again.load();
    await again.refresh(now + 60_000);
    expect(logs.some((m) => m.startsWith("rediscovering"))).toBe(false);
    // Once the scan is older than universeIntervalMin, it runs again.
    await again.refresh(now + 4 * 3_600_000);
    expect(logs.some((m) => m.startsWith("rediscovering"))).toBe(true);
  });

  it("puts a theme on Forming when exit tests leave only 1-2 coins", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const now = Date.parse(d.fx.recordedAt);
    // Let the exit quotes of only the first three basket coins succeed.
    const first = await new SnapshotService(d, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "a.json"), log: () => {} }).refresh(now);
    const keep = new Set(first.baskets["solana-meme-coins"]!.tokens.slice(0, 2).map((t) => t.mint));
    const snap = await new SnapshotService({ ...d, jup: onlyRoutes(keep) }, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "b.json"), log: () => {} }).refresh(now);

    expect(snap.narratives.narratives).toEqual([]);
    expect(snap.narratives.noSafeBasket!.map((n) => n.id)).toEqual(["solana-meme-coins"]);
    const w = snap.narratives.watchlist.find((n) => n.id === "solana-meme-coins")!;
    expect(w).toMatchObject({ flag: "watchlist", needed: 3 });
    expect(w.passingTokens).toHaveLength(2);
    expect(w.basket).toBeUndefined();
  });
});
