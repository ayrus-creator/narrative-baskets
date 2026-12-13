import { config } from "../config.js";
import { mean } from "./stats.js";

export type RiskLevel = "LOW" | "MODERATE" | "HIGH" | "VERY_HIGH";
const LEVELS: RiskLevel[] = ["LOW", "MODERATE", "HIGH", "VERY_HIGH"];

export interface RiskInput {
  weight: number;
  dailyReturns: number[];
  liquidityUsd: number;
  stressImpact: number | null;
}

export interface RiskResult {
  level: RiskLevel;
  basketVolatility: number;
  weightedLiquidityUsd: number;
  weightedStressImpact: number | null;
  reasons: string[];
}

/** Annualized volatility of the weighted basket, using the full covariance of daily returns. */
export function basketVolatility(items: { weight: number; dailyReturns: number[] }[]): number {
  const usable = items.filter((i) => i.dailyReturns.length >= 2);
  if (!usable.length) return 0;
  const n = Math.min(...usable.map((i) => i.dailyReturns.length));
  const rs = usable.map((i) => i.dailyReturns.slice(-n));
  const ms = rs.map(mean);
  let variance = 0;
  for (let a = 0; a < rs.length; a++) {
    for (let b = 0; b < rs.length; b++) {
      let cov = 0;
      for (let t = 0; t < n; t++) cov += (rs[a]![t]! - ms[a]!) * (rs[b]![t]! - ms[b]!);
      cov /= n - 1;
      variance += usable[a]!.weight * usable[b]!.weight * cov;
    }
  }
  return Math.sqrt(Math.max(0, variance) * 365);
}

export function riskometer(items: RiskInput[]): RiskResult {
  const R = config.riskometer;
  const vol = basketVolatility(items);
  const wsum = items.reduce((s, i) => s + i.weight, 0) || 1;
  const liq = items.reduce((s, i) => s + i.weight * i.liquidityUsd, 0) / wsum;
  const withStress = items.filter((i) => i.stressImpact != null);
  const stress = withStress.length
    ? withStress.reduce((s, i) => s + i.weight * i.stressImpact!, 0) / withStress.reduce((s, i) => s + i.weight, 0)
    : null;

  let idx = vol <= R.volBands[0] ? 0 : vol <= R.volBands[1] ? 1 : vol <= R.volBands[2] ? 2 : 3;
  const reasons = [`basket volatility ${(vol * 100).toFixed(0)}% annualized → ${LEVELS[idx]}`];
  if (liq < R.thinLiquidityUsd) {
    idx++;
    reasons.push(`weighted pool liquidity $${(liq / 1e6).toFixed(2)}M < $${(R.thinLiquidityUsd / 1e6).toFixed(1)}M → +1`);
  }
  if (stress != null && stress > R.stressImpactBump) {
    idx++;
    reasons.push(`weighted ${config.exitTest.stressMultiplier}x stress impact ${(stress * 100).toFixed(2)}% > ${(R.stressImpactBump * 100).toFixed(0)}% → +1`);
  }
  return { level: LEVELS[Math.min(idx, 3)]!, basketVolatility: vol, weightedLiquidityUsd: liq, weightedStressImpact: stress, reasons };
}
