import { describe, expect, it } from "vitest";
import type { OnchainPools, OnchainTokenInfo, OnchainTopHolders } from "../src/clients/types.js";
import { type CheckResult, excludedAssetReason, marketChecks, onchainChecks } from "../src/engine/safety.js";
import { NOW, fixture, market } from "./helpers.js";

const byId = (checks: CheckResult[], id: string) => checks.find((c) => c.id === id)!;

describe("market-level gates", () => {
  it("passes a healthy token", () => {
    const { checks, fdvToMcap } = marketChecks(market({ id: "alpha" }), new Set());
    expect(checks.every((c) => c.status === "pass")).toBe(true);
    expect(fdvToMcap).toBeCloseTo(1.2);
  });

  it("fails low volume and FDV > 3x market cap with reasons", () => {
    const { checks } = marketChecks(market({ id: "alpha", total_volume: 50_000, fully_diluted_valuation: 200_000_000 }), new Set());
    expect(byId(checks, "volume_24h").status).toBe("fail");
    expect(byId(checks, "volume_24h").reason).toMatch(/below \$100\.0k/);
    expect(byId(checks, "fdv_mcap").status).toBe("fail");
    expect(byId(checks, "fdv_mcap").reason).toMatch(/4\.00x/);
  });

  it("fails when market cap is unknown", () => {
    const { checks } = marketChecks(market({ id: "alpha", market_cap: 0 }), new Set());
    expect(byId(checks, "fdv_mcap").reason).toBe("market cap unknown");
  });

  it("excludes stablecoins and wrapped tokens", () => {
    expect(excludedAssetReason(market({ id: "x" }), new Set(["x"]))).toMatch(/category/);
    expect(excludedAssetReason(market({ id: "wrapped-btc", name: "Wrapped BTC" }), new Set())).toMatch(/wrapped/);
    expect(excludedAssetReason(market({ id: "usd-thing", symbol: "usdx", name: "USD Thing", current_price: 1.001 }), new Set())).toBe("stablecoin");
    expect(excludedAssetReason(market({ id: "wormhole", symbol: "w", name: "Wormhole" }), new Set())).toBeNull();
  });
});

describe("onchain gates", () => {
  const goodInfo = fixture<OnchainTokenInfo>("unit/token-info-good.json");
  const badInfo = fixture<OnchainTokenInfo>("unit/token-info-bad.json");
  const goodPools = fixture<OnchainPools>("unit/pools-good.json");
  const badPools = fixture<OnchainPools>("unit/pools-young-thin-wash.json");
  const goodHolders = fixture<OnchainTopHolders>("unit/holders-good.json");
  const badHolders = fixture<OnchainTopHolders>("unit/holders-concentrated.json");

  it("passes a healthy token and records metrics", () => {
    const { checks, metrics } = onchainChecks(goodInfo, goodPools, goodHolders, NOW);
    expect(checks.filter((c) => c.status !== "pass")).toEqual([]);
    expect(metrics.bestPoolLiquidityUsd).toBe(2_000_000);
    expect(metrics.decimals).toBe(6);
    // Oldest *major* pool is PoolA (2025-06-01); PoolC is older but tiny, PoolB is young.
    expect(metrics.oldestMajorPoolAgeDays).toBeGreaterThan(500);
    expect(metrics.oldestMajorPoolAgeDays).toBeLessThan(600);
  });

  it("excludes pool, exchange, burn and labelled vault holders from top-10", () => {
    const { metrics } = onchainChecks(goodInfo, goodPools, goodHolders, NOW);
    // Kept: W4..W14 minus W6 → top 10 = 5+4+3+3+2+2+2+1.5+1+1 = 24.5%
    expect(metrics.top10HolderShare).toBeCloseTo(0.245);
  });

  it("fails every onchain gate with a reason for a bad token", () => {
    const { checks } = onchainChecks(badInfo, badPools, badHolders, NOW);
    expect(byId(checks, "authorities").reason).toBe("UNRESOLVED: mint holder unknown (CoinGecko: yes; RPC not available)");
    expect(byId(checks, "honeypot").status).toBe("fail");
    expect(byId(checks, "liquidity").reason).toMatch(/\$200\.0k below \$250\.0k/);
    expect(byId(checks, "wash_trading").reason).toMatch(/25\.00 > 20/);
    expect(byId(checks, "pool_age").reason).toMatch(/12d old/);
    expect(byId(checks, "holders").reason).toMatch(/55\.0%/);
  });

  it("fails closed when data is missing", () => {
    const { checks } = onchainChecks(null, null, null, NOW);
    expect(byId(checks, "authorities").status).toBe("fail");
    expect(byId(checks, "liquidity").status).toBe("fail");
    expect(byId(checks, "holders").status).toBe("fail");
  });
});
