import { config } from "../config.js";
import type { QuoteSource } from "../clients/types.js";

export interface QuoteOutcome {
  usdIn: number;
  usdOut: number | null;
  /** Jupiter priceImpactPct as a fraction (0.01 = 1%). */
  priceImpact: number | null;
  /** 1 − usdOut/usdIn, against the CoinGecko price: impact + fees + price drift. */
  exitCost: number | null;
  route: string[];
  error?: string;
}

export interface ExitTestResult {
  passed: boolean;
  reason?: string;
  quote: QuoteOutcome;
  stress?: QuoteOutcome;
}

/** Convert a USD amount of a token into raw base units. */
export function usdToRawAmount(usd: number, priceUsd: number, decimals: number): bigint {
  if (!(priceUsd > 0) || !(usd > 0)) return 0n;
  const raw = Math.floor((usd / priceUsd) * 10 ** decimals);
  return raw > 0 ? BigInt(raw) : 0n;
}

export async function quoteSell(
  jup: QuoteSource,
  mint: string,
  usd: number,
  priceUsd: number,
  decimals: number,
): Promise<QuoteOutcome> {
  const amount = usdToRawAmount(usd, priceUsd, decimals);
  if (amount === 0n) return { usdIn: usd, usdOut: null, priceImpact: null, exitCost: null, route: [], error: "amount rounds to zero" };
  try {
    const q = await jup.quote(mint, config.usdcMint, amount);
    const usdOut = Number(q.outAmount) / 1e6; // USDC has 6 decimals
    return {
      usdIn: usd,
      usdOut,
      priceImpact: Math.abs(Number(q.priceImpactPct)),
      exitCost: 1 - usdOut / usd,
      route: [...new Set(q.routePlan.map((r) => r.swapInfo.label))],
    };
  } catch (e) {
    return { usdIn: usd, usdOut: null, priceImpact: null, exitCost: null, route: [], error: (e as Error).message.slice(0, 200) };
  }
}

/** Sell `positionUsd` of the token to USDC; fail above the max price impact. Optionally run the 10x stress quote. */
export async function exitTest(
  jup: QuoteSource,
  mint: string,
  positionUsd: number,
  priceUsd: number,
  decimals: number,
  withStress: boolean,
  /** Override the impact limit (tighter for multisig-controlled tokens). */
  max: number = config.exitTest.maxPriceImpact,
): Promise<ExitTestResult> {
  const quote = await quoteSell(jup, mint, positionUsd, priceUsd, decimals);
  let passed = true;
  let reason: string | undefined;
  if (quote.error) {
    passed = false;
    reason = `no Jupiter route to USDC (${quote.error})`;
  } else if (quote.priceImpact! > max) {
    passed = false;
    reason = `exit price impact ${(quote.priceImpact! * 100).toFixed(2)}% > ${+(max * 100).toFixed(2)}%`;
  }
  const result: ExitTestResult = { passed, reason, quote };
  if (withStress) {
    result.stress = await quoteSell(jup, mint, positionUsd * config.exitTest.stressMultiplier, priceUsd, decimals);
  }
  return result;
}
