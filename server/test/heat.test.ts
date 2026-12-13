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
