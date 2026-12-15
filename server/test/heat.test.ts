import { describe, expect, it } from "vitest";
import type { OnchainPools, OnchainTokenInfo, OnchainTopHolders } from "../src/clients/types.js";
import { aggregate24hChange, aggregate7dChange, breadth, computeHeat, heatBand, market7dChange, medianVolatility, oneCoinCheck, volumeTrend } from "../src/engine/heat.js";
import { STAYING_LABEL, stayingPower } from "../src/engine/stayingPower.js";
import { NOW, fixture, market } from "./helpers.js";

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
    // Hot enough on the numbers, but narrow: held just under the Rising band.
    expect(h.temperature).toBe(54);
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
  const { classifyNarrative, gateSummary, categoryExclusion } = await import("../src/engine/narratives.js");
  const { runSafety } = await import("../src/engine/safety.js");
  const { computeHeat } = await import("../src/engine/heat.js");
  const hot = computeHeat(["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: 20 })), 0, 1.6);
  const cool = computeHeat(["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: -5 })), 0.02, 0.8);
  const passedBy = { revoked: 0, bridged: 0, multisig: 0 };

  it("counts tokens passing every non-quote gate (onchain included) and ranks failure reasons", async () => {
    const goodInfo = fixture<OnchainTokenInfo>("unit/token-info-good.json");
    const badInfo = fixture<OnchainTokenInfo>("unit/token-info-bad.json"); // mint authority active + honeypot
    const src = {
      tokenInfo: async (mint: string) => (mint.startsWith("bad") ? badInfo : goodInfo),
      tokenPools: async () => fixture<OnchainPools>("unit/pools-good.json"),
      topHolders: async () => fixture<OnchainTopHolders>("unit/holders-good.json"),
    } as unknown as Parameters<typeof runSafety>[0];
    const tokens = [
      market({ id: "ok1" }),
      market({ id: "ok2" }),
      market({ id: "bad1" }),
      market({ id: "thin1", total_volume: 10 }),
      market({ id: "thin2", total_volume: 10, fully_diluted_valuation: 500_000_000 }),
      market({ id: "stable", name: "USD Coin", symbol: "usdc", current_price: 1 }),
    ].map((m) => ({ coinId: m.id, mint: `${m.id}Mint`, market: m }));
    const g = gateSummary(await runSafety(src, tokens, { exclusionIds: new Set(), now: NOW }), 10);
    expect(g.passed).toBe(2);
    expect(g.failed).toBe(4);
    expect(g.passedBy).toEqual({ revoked: 2, bridged: 0, multisig: 0 });
    expect(g.topFailureReasons[0]).toMatchObject({ check: "volume_24h", count: 2 });
    expect(Object.fromEntries(g.topFailureReasons.map((r) => [r.check, r.count]))).toEqual({
      volume_24h: 2, fdv_mcap: 1, asset_type: 1, authorities: 1, honeypot: 1,
    });
  });

  it("basketable at 3+ passing tokens regardless of heat (3 = a small orbit)", () => {
    expect(classifyNarrative({ passed: 3, failed: 0, passedBy, topFailureReasons: [] }, cool)).toBe("basketable");
    expect(classifyNarrative({ passed: 4, failed: 0, passedBy, topFailureReasons: [] }, cool)).toBe("basketable");
  });
  it("flags HOT categories with fewer than 3 passing tokens", () => {
    expect(hot.label).toBe("HOT");
    expect(classifyNarrative({ passed: 2, failed: 9, passedBy, topFailureReasons: [] }, hot)).toBe("hot_no_safe_basket");
  });
  it("omits non-HOT categories with fewer than 3 passing tokens", () => {
    expect(classifyNarrative({ passed: 1, failed: 9, passedBy, topFailureReasons: [] }, cool)).toBeNull();
  });

  it("blocklists non-narrative categories with a reason, and keeps real narratives", () => {
    const reason = (id: string) => categoryExclusion(id)?.reason ?? null;
    expect(reason("binance-launchpool")).toMatch(/exchange list/);
    expect(reason("metadao-launchpad")).toMatch(/launchpad/);
    expect(reason("pump-fun")).toMatch(/launchpad venue/);
    expect(reason("letsbonk-fun-ecosystem")).toMatch(/launchpad venue/);
    expect(reason("yzi-labs-portfolio")).toMatch(/VC/);
    expect(reason("solana-ecosystem")).toMatch(/ecosystem/);
    expect(reason("osmosis-ecosytem")).toMatch(/ecosystem/); // CoinGecko's typo
    expect(reason("made-in-usa")).toMatch(/country/);
    expect(reason("usd-stablecoin")).toMatch(/stablecoin/);
    expect(reason("bridged-weth")).toMatch(/wrapped/);
    expect(reason("wormhole-assets")).toMatch(/wrapped/);
    expect(reason("liquid-staked-sol")).toMatch(/liquid staking/);
    expect(reason("xstocks-ecosystem")).toMatch(/tokenized-securities/);
    for (const keep of ["solana-meme-coins", "artificial-intelligence", "ai-agents", "depin", "x402-ecosystem", "virtuals-protocol-ecosystem", "liquid-staking-governance-tokens", "decentralized-perpetuals", "cat-themed-coins"]) {
      expect(reason(keep)).toBeNull();
    }
  });
});

describe("one heat scale, 0-100", () => {
  const four = (p7: number, p24: number | null = null) =>
    ["a", "b", "c", "d"].map((id) => market({ id, market_cap: 100, price_change_percentage_7d_in_currency: p7, price_change_percentage_24h_in_currency: p24 }));

  it("level with the benchmark is mid-scale; the bands give the labels", () => {
    const level = computeHeat(four(0, 0), 0, 1, 0);
    expect(level.temperature).toBeGreaterThan(35);
    expect(level.temperature).toBeLessThan(55);
    expect([heatBand(90), heatBand(55), heatBand(54.9), heatBand(30), heatBand(29.9)]).toEqual(["HOT", "HOT", "WARM", "WARM", "COOLING"]);
    expect(level.score).toBeCloseTo(level.temperature / 100);
  });

  it("moves smoothly with 7d and 24h performance against the benchmark (no jumps)", () => {
    let prev = -1;
    // Coins spread around the theme's move, as in real categories (so breadth changes coin by coin).
    const spread = (p: number) =>
      [-9, -6, -3, 0, 3, 6, 9].map((o, i) =>
        market({ id: `c${i}`, market_cap: 100, price_change_percentage_7d_in_currency: p + o, price_change_percentage_24h_in_currency: (p + o) / 4 }),
      );
    for (let p = -30; p <= 30; p += 2) {
      const t = computeHeat(spread(p), 0, 1.2, 0).temperature;
      expect(t).toBeGreaterThanOrEqual(prev);
      if (prev >= 0) expect(t - prev).toBeLessThan(8);
      prev = t;
    }
    // A 24h pop warms it; a 24h drop cools it.
    expect(computeHeat(four(5, 8), 0, 1.2, 0).temperature).toBeGreaterThan(computeHeat(four(5, -8), 0, 1.2, 0).temperature);
    expect(aggregate24hChange(four(0, 10))).toBeCloseTo(0.1);
    expect(aggregate24hChange([market({ id: "a", market_cap: 100, price_change_percentage_24h: null, price_change_percentage_24h_in_currency: null })])).toBeNull();
  });

  it("a strong, broad rally is a giant (85+); a lagging one is cold (under 30)", () => {
    expect(computeHeat(four(40, 12), 0, 2.2, 0).temperature).toBeGreaterThanOrEqual(85);
    expect(computeHeat(four(-25, -8), 0, 0.6, 0).temperature).toBeLessThan(30);
  });

  it("30-day volatility: median of the top coins' annualized daily swings", () => {
    const series = (k: number) => Array.from({ length: 31 }, (_, i) => [i * D, 100 * (1 + (i % 2 ? k : 0))] as [number, number]);
    const v = medianVolatility([series(0.01), series(0.05), series(0.1)])!;
    expect(v).toBeGreaterThan(medianVolatility([series(0.01)])!);
    expect(v).toBeLessThan(medianVolatility([series(0.1)])!);
    expect(medianVolatility([])).toBeNull();
  });
});

describe("staying power (a text chip, not the body)", () => {
  it("big calm themes last months, small or wild ones days, the rest weeks", () => {
    expect(stayingPower({ id: "decentralized-finance-defi", name: "DeFi", categoryMarketCapUsd: 8e10, volatility30d: 0.8 }).kind).toBe("giant");
    expect(stayingPower({ id: "solana-meme-coins", name: "Solana Meme", categoryMarketCapUsd: 8e9, volatility30d: 1.1 }).kind).toBe("wave");
    expect(stayingPower({ id: "cat-themed-coins", name: "Cat-Themed", categoryMarketCapUsd: 9e8, volatility30d: 1 }).kind).toBe("flash");
    expect(stayingPower({ id: "x", name: "Tiny", categoryMarketCapUsd: 1e8, volatility30d: 0.5 }).kind).toBe("flash");
    expect(stayingPower({ id: "y", name: "Wild", categoryMarketCapUsd: 4e10, volatility30d: 2.5 }).kind).toBe("flash");
    expect(stayingPower({ id: "z", name: "Mid", categoryMarketCapUsd: 1e9, volatility30d: 1 }).kind).toBe("wave");
    expect(STAYING_LABEL).toEqual({ giant: "Big theme · usually months", wave: "Mid wave · usually weeks", flash: "Fast hype · often days" });
  });
});
