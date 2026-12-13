import { describe, expect, it } from "vitest";
import { annualizedVol, dailySeries, logReturns } from "../src/engine/stats.js";
import { inverseVolWeights, qualityScore } from "../src/engine/weights.js";

const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

describe("stats", () => {
  it("collapses intraday points to one per UTC day", () => {
    const d = 86_400_000;
    expect(dailySeries([[0, 1], [d / 2, 2], [d, 3], [d + 5, 4], [2 * d, 5]])).toEqual([2, 4, 5]);
  });
  it("annualizes daily log-return volatility", () => {
    const closes = [100, 110, 100, 110, 100];
    const r = logReturns(closes);
    expect(r[0]).toBeCloseTo(Math.log(1.1));
    expect(annualizedVol(r)).toBeGreaterThan(1.5);
  });
});

describe("inverse-volatility weights", () => {
  it("weights inversely to volatility and sums to 1", () => {
    const items = [
      { id: "a", annualVol: 0.5, liquidityUsd: 1e9 },
      { id: "b", annualVol: 1.0, liquidityUsd: 1e9 },
      { id: "c", annualVol: 1.0, liquidityUsd: 1e9 },
      { id: "d", annualVol: 2.0, liquidityUsd: 1e9 },
    ];
    const { weights, unallocated } = inverseVolWeights(items, 100);
    expect(sum(weights)).toBeCloseTo(1);
    expect(unallocated).toBe(0);
    expect(weights.get("b")).toBeCloseTo(weights.get("c")!);
    expect(weights.get("b")!).toBeGreaterThan(weights.get("d")!);
  });

  it("applies a per-token authority cap (20% for bridged / multisig) and labels it", () => {
    const items = [
      { id: "bridged", annualVol: 0.2, liquidityUsd: 1e9, maxWeight: 0.2 },
      { id: "b", annualVol: 1, liquidityUsd: 1e9 },
      { id: "c", annualVol: 1, liquidityUsd: 1e9 },
      { id: "d", annualVol: 1, liquidityUsd: 1e9 },
    ];
    const { weights, caps, unallocated } = inverseVolWeights(items, 100);
    expect(weights.get("bridged")).toBeCloseTo(0.2);
    expect(caps.get("bridged")!.binding).toBe("authority");
    expect(sum(weights) + unallocated).toBeCloseTo(1);
    for (const id of ["b", "c", "d"]) expect(weights.get(id)).toBeCloseTo(0.8 / 3);
  });

  it("caps at 30% and redistributes the excess", () => {
    const items = [
      { id: "calm", annualVol: 0.1, liquidityUsd: 1e9 },
      { id: "b", annualVol: 1, liquidityUsd: 1e9 },
      { id: "c", annualVol: 1, liquidityUsd: 1e9 },
      { id: "d", annualVol: 1, liquidityUsd: 1e9 },
    ];
    const { weights, caps } = inverseVolWeights(items, 100);
    expect(weights.get("calm")).toBeCloseTo(0.3);
    expect(caps.get("calm")!.binding).toBe("max_weight");
    for (const id of ["b", "c", "d"]) expect(weights.get(id)).toBeCloseTo(0.7 / 3);
    for (const w of weights.values()) expect(w).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it("caps each position at 0.5% of its pool liquidity", () => {
    // $100k basket: a $2M pool allows $10k = 10% max weight.
    const items = [
      { id: "thin", annualVol: 0.3, liquidityUsd: 2_000_000 },
      { id: "b", annualVol: 1, liquidityUsd: 1e9 },
      { id: "c", annualVol: 1, liquidityUsd: 1e9 },
      { id: "d", annualVol: 1, liquidityUsd: 1e9 },
    ];
    const { weights, caps } = inverseVolWeights(items, 100_000);
    expect(weights.get("thin")).toBeCloseTo(0.1);
    expect(caps.get("thin")!.binding).toBe("pool_liquidity");
    expect(sum(weights)).toBeCloseTo(1);
  });

  it("leaves cash unallocated when every token is capped", () => {
    const items = ["a", "b", "c", "d"].map((id) => ({ id, annualVol: 1, liquidityUsd: 1_000_000 }));
    // $1M basket, $1M pools → each capped at 0.5%
    const { unallocated } = inverseVolWeights(items, 1_000_000);
    expect(unallocated).toBeCloseTo(0.98);
  });
});

describe("quality score", () => {
  it("rewards deep, old, spread, calm tokens", () => {
    const good = qualityScore({ bestPoolLiquidityUsd: 10_000_000, oldestMajorPoolAgeDays: 400, top10HolderShare: 0.1 }, 0.5);
    const bad = qualityScore({ bestPoolLiquidityUsd: 260_000, oldestMajorPoolAgeDays: 31, top10HolderShare: 0.45 }, 2.5);
    expect(good.total).toBeCloseTo(0.35 + 0.2 + 0.25 * 0.8 + 0.2);
    expect(bad.total).toBeLessThan(0.15);
  });
});
