import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { QuoteSource } from "../src/clients/types.js";
import { gateSummary, onWatchlist } from "../src/engine/narratives.js";
import { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

describe("watchlist", () => {
  it("takes themes with 2-3 passing coins (a basket needs 4)", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => onWatchlist(n))).toEqual([false, false, true, true, false, false]);
  });

  it("gives failure reasons in plain English", () => {
    const g = gateSummary([
      { passed: false, checks: [{ id: "volume_24h", name: "v", status: "fail" }], metrics: {} },
      { passed: false, checks: [{ id: "volume_24h", name: "v", status: "fail" }], metrics: {} },
      { passed: false, checks: [{ id: "holders", name: "h", status: "fail" }], metrics: {} },
    ] as never);
    expect(g.topFailureReasons.map((r) => r.plain)).toEqual(["2 coins trade too little each day.", "1 coin is owned mostly by its top 10 holders."]);
  });

  it("puts a theme on the watchlist when exit tests leave only 2-3 coins", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const now = Date.parse(d.fx.recordedAt);
    // Let the exit quotes of only the first three basket coins succeed.
    const first = await new SnapshotService(d, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "a.json"), log: () => {} }).refresh(now);
    const keep = new Set(first.baskets["solana-meme-coins"]!.tokens.slice(0, 3).map((t) => t.mint));
    // Recorded quotes only cover the original position sizes, so answer the kept coins synthetically.
    const jup: QuoteSource = {
      quote: async (inMint, outMint, amount) => {
        if (!keep.has(inMint)) throw new Error("HTTP 400: no route");
        return {
          inputMint: inMint, inAmount: amount.toString(), outputMint: outMint, outAmount: "1000000", otherAmountThreshold: "990000",
          swapMode: "ExactIn", slippageBps: 50, priceImpactPct: "0.001", routePlan: [{ swapInfo: { ammKey: "x", label: "Test" }, percent: 100 }],
        };
      },
    };
    const snap = await new SnapshotService({ ...d, jup }, { file: join(mkdtempSync(join(tmpdir(), "nb-w-")), "b.json"), log: () => {} }).refresh(now);

    expect(snap.narratives.narratives).toEqual([]);
    expect(snap.narratives.noSafeBasket!.map((n) => n.id)).toEqual(["solana-meme-coins"]);
    const w = snap.narratives.watchlist.find((n) => n.id === "solana-meme-coins")!;
    expect(w).toMatchObject({ flag: "watchlist", needed: 4 });
    expect(w.passingTokens).toHaveLength(3);
    expect(w.basket).toBeUndefined();
  });
});
