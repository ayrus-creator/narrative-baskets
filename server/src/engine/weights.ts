import { config } from "../config.js";
import type { TokenMetrics } from "./safety.js";
import { clamp01 } from "./stats.js";

const W = config.weights;
const Q = W.quality;

export interface QualityScore {
  total: number;
  components: { liquidity: number; age: number; holders: number; volatility: number };
}

/** 0..1 quality from liquidity depth, pool age, holder spread and volatility (absolute scales from config). */
export function qualityScore(m: TokenMetrics, annualVol: number): QualityScore {
  const [lo, hi] = Q.liquidityLog10Range;
  const liquidity = clamp01((Math.log10(Math.max(1, m.bestPoolLiquidityUsd ?? 0)) - lo) / (hi - lo));
  const age = clamp01((m.oldestMajorPoolAgeDays ?? 0) / Q.fullScoreAgeDays);
  const holders = clamp01(1 - (m.top10HolderShare ?? 1) / config.safety.maxTop10HolderShare);
  const [vLo, vHi] = Q.volRange;
  const volatility = clamp01(1 - (annualVol - vLo) / (vHi - vLo));
  const w = Q.weights;
  const total = liquidity * w.liquidity + age * w.age + holders * w.holders + volatility * w.volatility;
  return { total, components: { liquidity, age, holders, volatility } };
}

export interface WeightInput {
  id: string;
  annualVol: number;
  /** Best-pool liquidity, used for the per-position liquidity cap. */
  liquidityUsd: number;
  /** Extra per-token cap (e.g. 20% for bridged / multisig authority). */
  maxWeight?: number;
}

export type CapBinding = "max_weight" | "pool_liquidity" | "authority" | null;

export interface WeightResult {
  weights: Map<string, number>;
  caps: Map<string, { cap: number; binding: CapBinding; kind: Exclude<CapBinding, null> }>;
  /** Share of the basket left in cash because every token hit its cap. */
  unallocated: number;
}

/** The per-coin cap for an orbit of `n` coins: 40% for a small orbit (3 coins), 30% otherwise. */
export const maxWeightFor = (n: number): number => (n > 0 && n < W.fullOrbitTokens ? W.smallOrbitMaxWeight : W.maxWeight);

/** A small orbit: fewer than fullOrbitTokens coins. */
export const isSmallOrbit = (n: number): boolean => n < W.fullOrbitTokens;

/**
 * Inverse-volatility weights with per-token caps:
 *  - at most `maxWeight` (30%; 40% in a 3-coin small orbit)
 *  - position USD at most `maxShareOfPoolLiquidity` (0.5%) of the token's best pool
 *  - at most the item's own `maxWeight` (bridged / multisig authority).
 * Excess above a cap is redistributed to the uncapped tokens (water-filling).
 */
export function inverseVolWeights(items: WeightInput[], basketUsd: number): WeightResult {
  const caps: WeightResult["caps"] = new Map();
  const maxW = maxWeightFor(items.length);
  for (const it of items) {
    const liqCap = basketUsd > 0 ? (it.liquidityUsd * W.maxShareOfPoolLiquidity) / basketUsd : Infinity;
    const authCap = it.maxWeight ?? Infinity;
    const cap = Math.min(maxW, liqCap, authCap);
    const kind = cap === liqCap && liqCap < maxW ? "pool_liquidity" : cap === authCap && authCap < maxW ? "authority" : "max_weight";
    caps.set(it.id, { cap, binding: null, kind });
  }
  const raw = new Map(items.map((it) => [it.id, 1 / Math.max(it.annualVol, W.minAnnualVol)]));
  const weights = new Map<string, number>();
  let free = items.map((it) => it.id);
  let remaining = 1;
  while (free.length) {
    const total = free.reduce((s, id) => s + raw.get(id)!, 0);
    const over = free.filter((id) => (remaining * raw.get(id)!) / total > caps.get(id)!.cap + 1e-12);
    if (over.length === 0) {
      for (const id of free) weights.set(id, (remaining * raw.get(id)!) / total);
      remaining = 0;
      break;
    }
    for (const id of over) {
      const c = caps.get(id)!;
      weights.set(id, c.cap);
      remaining -= c.cap;
      c.binding = c.kind;
    }
    free = free.filter((id) => !over.includes(id));
  }
  return { weights, caps, unallocated: Math.max(0, remaining) };
}
