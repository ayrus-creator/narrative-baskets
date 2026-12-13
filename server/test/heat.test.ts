import { describe, expect, it } from "vitest";
import { aggregate7dChange, breadth, computeHeat, market7dChange, oneCoinCheck, volumeTrend } from "../src/engine/heat.js";
import { market } from "./helpers.js";

const D = 86_400_000;
const flatChart = (first: number, last: number) => ({ market_cap_chart: { market_cap: [[0, first], [D, last]] as [number, number][], volume: [] } });

describe("narrative heat", () => {
  it("reconstructs 7d market-cap change from per-coin price changes", () => {
    // 110 now after +10% → 100 before; 90 now after −10% → 100 before.
    const { change } = aggregate7dChange([
      market({ id: "a", market_cap: 110, price_change_percentage_7d_in_currency: 10 }),
      market({ id: "b", market_cap: 90, price_change_percentage_7d_in_currency: -10 }),
    ]);
    expect(change).toBeCloseTo(0);
  });

  it("measures overall market change from the global chart", () => {
    expect(market7dChange(flatChart(100, 103))).toBeCloseTo(0.03);
  });

  it("computes breadth over tokens with a known 7d change", () => {
    const ms = [10, -2, 3, null].map((p, i) => market({ id: `t${i}`, price_change_percentage_7d_in_currency: p }));
    expect(breadth(ms)).toBeCloseTo(2 / 3);
  });

  it("flags a one-coin narrative above 60% of the gain", () => {
    const deltas = new Map([["big", 70], ["b", 20], ["c", 10], ["d", -50]]);
    expect(oneCoinCheck(deltas, 0.05)).toEqual({ flagged: true, coinId: "big", shareOfGain: 0.7 });
    expect(oneCoinCheck(new Map([["a", 50], ["b", 50]]), 0.05).flagged).toBe(false);
    expect(oneCoinCheck(deltas, -0.01).flagged).toBe(false);
  });

  it("computes volume trend as last-7d avg over prior avg", () => {
    const s = (vals: number[]) => vals.map((v, i) => [i * D, v] as [number, number]);
    const rising = s([...Array(23).fill(100), ...Array(7).fill(150)]);
    expect(volumeTrend([rising, rising])).toBeCloseTo(1.5);
    expect(volumeTrend([s([1, 2, 3])])).toBeNull();
  });

  it("labels a broad, outperforming, volume-rising narrative HOT", () => {
    const ms = ["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 20 }));
    const h = computeHeat(ms, 0.01, 1.6);
    expect(h.label).toBe("HOT");
    expect(h.oneCoin.flagged).toBe(false);
  });

  it("labels a lagging narrative COOLING and never HOT when under the market", () => {
    const ms = ["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: -8 }));
    expect(computeHeat(ms, 0.02, 0.8).label).toBe("COOLING");
    const up = ["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 1 }));
    expect(computeHeat(up, 0.05, 3).label).not.toBe("HOT");
  });

  it("does not call a narrative HOT when fewer than half its tokens are up", () => {
    const ms = [
      ...["a", "b"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 40 })),
      ...["c", "d", "e"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: -1 })),
    ];
    const h = computeHeat(ms, 0, 1.6);
    expect(h.score).toBeGreaterThanOrEqual(0.6);
    expect(h.label).toBe("WARM");
  });

  it("penalizes a one-coin narrative", () => {
    const ms = [
      market({ id: "big", market_cap: 1000, price_change_percentage_7d_in_currency: 40 }),
      ...["b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 1 })),
    ];
    const h = computeHeat(ms, 0, 1.2);
    expect(h.oneCoin).toMatchObject({ flagged: true, coinId: "big" });
  });
});

describe("narrative classification", async () => {
  const { classifyNarrative, marketGateSummary } = await import("../src/engine/narratives.js");
  const { computeHeat } = await import("../src/engine/heat.js");
  const cat = { id: "c", name: "C", market_cap: 1, market_cap_change_24h: 0, content: null, top_3_coins_id: [], top_3_coins: [], volume_24h: 1, updated_at: "" };
  const uni = (ms: ReturnType<typeof market>[]) => ({ category: cat, markets: ms, eligible: true, solanaTokens: ms.map((m) => ({ coinId: m.id, mint: `${m.id}Mint`, market: m })) });
  const hot = computeHeat(["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 20 })), 0, 1.6);
  const cool = computeHeat(["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: -5 })), 0.02, 0.8);

  it("counts market-gate passes and ranks failure reasons", () => {
    const u = uni([
      market({ id: "ok1" }),
      market({ id: "ok2" }),
      market({ id: "thin1", total_volume: 10 }),
      market({ id: "thin2", total_volume: 10, fully_diluted_valuation: 500_000_000 }),
      market({ id: "thin3", total_volume: 10 }),
      market({ id: "stable", name: "USD Coin", symbol: "usdc", current_price: 1 }),
    ]);
    const g = marketGateSummary(u, new Set());
    expect(g.passed).toBe(2);
    expect(g.failed).toBe(4);
    expect(g.topFailureReasons.map((r) => [r.check, r.count])).toEqual([["volume_24h", 3], ["fdv_mcap", 1], ["asset_type", 1]]);
  });

  it("basketable at 4+ passing tokens regardless of heat", () => {
    expect(classifyNarrative({ passed: 4, failed: 0, topFailureReasons: [] }, cool)).toBe("basketable");
  });
  it("flags HOT categories with fewer than 4 passing tokens", () => {
    expect(hot.label).toBe("HOT");
    expect(classifyNarrative({ passed: 3, failed: 9, topFailureReasons: [] }, hot)).toBe("hot_no_safe_basket");
  });
  it("omits non-HOT categories with fewer than 4 passing tokens", () => {
    expect(classifyNarrative({ passed: 1, failed: 9, topFailureReasons: [] }, cool)).toBeNull();
  });
});
