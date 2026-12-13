import { describe, expect, it } from "vitest";
import { basketVolatility, riskometer } from "../src/engine/riskometer.js";

// Deterministic pseudo-random returns with a given daily stdev.
function series(seed: number, dailySd: number, n = 30): number[] {
  let x = seed;
  return Array.from({ length: n }, () => {
    x = (x * 16807) % 2147483647;
    return ((x / 2147483647) * 2 - 1) * dailySd * Math.sqrt(3);
  });
}

describe("riskometer", () => {
  it("diversification lowers basket volatility below the average single-token vol", () => {
    const a = series(1, 0.05), b = series(7, 0.05), c = series(13, 0.05), d = series(29, 0.05);
    const single = basketVolatility([{ weight: 1, dailyReturns: a }]);
    const basket = basketVolatility([a, b, c, d].map((r) => ({ weight: 0.25, dailyReturns: r })));
    expect(basket).toBeLessThan(single);
  });

  it("maps calm, liquid baskets to LOW and bumps for thin liquidity and stress impact", () => {
    const calm = [1, 2, 3, 4].map((s) => ({ weight: 0.25, dailyReturns: series(s * 11, 0.01), liquidityUsd: 5e6, stressImpact: 0.002 }));
    expect(riskometer(calm).level).toBe("LOW");
    const thin = calm.map((i) => ({ ...i, liquidityUsd: 400_000, stressImpact: 0.03 }));
    const r = riskometer(thin);
    expect(r.level).toBe("HIGH");
    expect(r.reasons).toHaveLength(3);
  });

  it("maps wild baskets to VERY_HIGH", () => {
    const wild = [1, 2, 3, 4].map((s) => ({ weight: 0.25, dailyReturns: series(s, 0.2), liquidityUsd: 5e6, stressImpact: 0 }));
    expect(riskometer(wild).level).toBe("VERY_HIGH");
  });
});
