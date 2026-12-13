import { config } from "../config.js";
import type { ChainSource, MarketDataSource, QuoteSource } from "../clients/types.js";
import { type AuthorityLabel, AuthorityInspector } from "./authority.js";
import { type ExitTestResult, exitTest } from "./exitTest.js";
import type { HeatResult } from "./heat.js";
import { categoryHeat, overallMarket7dChange } from "./narratives.js";
import { type RiskResult, riskometer } from "./riskometer.js";
import { type CheckResult, type SafetyResult, type TokenMetrics, failureReasons, runSafety } from "./safety.js";
import { annualizedVol, dailySeries, logReturns } from "./stats.js";
import { loadCategory, loadExclusionIds } from "./universe.js";
import { type CapBinding, type QualityScore, inverseVolWeights, qualityScore } from "./weights.js";

export interface BasketToken {
  coinId: string;
  symbol: string;
  name: string;
  mint: string;
  priceUsd: number;
  weight: number;
  positionUsd: number;
  capBinding: CapBinding;
  /** revoked / bridged / multisig, with the bridge or multisig program when there is one. */
  authority: { label: AuthorityLabel; via?: string; maxWeight?: number };
  annualVolatility: number;
  quality: QualityScore;
  metrics: TokenMetrics;
  checks: CheckResult[];
  exit: ExitTestResult;
}

export type RejectionStage = "safety" | "history" | "exit" | "not_selected";

export interface RejectedToken {
  coinId: string;
  symbol: string;
  name: string;
  mint: string;
  stage: RejectionStage;
  reasons: string[];
  checks: CheckResult[];
}

export interface BasketResult {
  category: { id: string; name: string };
  status: "ok" | "insufficient" | "ineligible";
  message?: string;
  basketUsd: number;
  solanaTokenCount: number;
  tokens: BasketToken[];
  rejected: RejectedToken[];
  unallocatedWeight: number;
  exitCost: {
    totalUsdIn: number;
    totalUsdOut: number;
    /** 1 − out/in across the whole basket (impact + fees vs CoinGecko price). */
    basketExitCost: number;
    weightedPriceImpact: number;
    stressMultiplier: number;
    stressWeightedPriceImpact: number | null;
    stressBasketExitCost: number | null;
  } | null;
  riskometer: RiskResult | null;
  heat: HeatResult;
  thresholds: Pick<typeof config, "universe" | "safety" | "authority" | "exitTest" | "weights" | "heat" | "riskometer">;
  generatedAt: string;
}

interface Candidate {
  safety: SafetyResult;
  returns: number[];
  vol: number;
  quality: QualityScore;
}

const W = config.weights;

/** Multisig-controlled tokens need the exit test to pass with margin too. */
const maxImpactFor = (s: SafetyResult) =>
  s.metrics.authority?.label === "multisig" ? config.exitTest.maxPriceImpact / config.authority.multisigMargin : config.exitTest.maxPriceImpact;

function rejectedFrom(s: SafetyResult, stage: RejectionStage, reasons: string[]): RejectedToken {
  const m = s.token.market;
  return { coinId: m.id, symbol: m.symbol.toUpperCase(), name: m.name, mint: s.token.mint, stage, reasons, checks: s.checks };
}

export async function buildBasket(
  src: MarketDataSource,
  jup: QuoteSource,
  categoryId: string,
  basketUsd: number = config.exitTest.defaultBasketUsd,
  now: number = Date.now(),
  chain?: ChainSource | AuthorityInspector,
): Promise<BasketResult> {
  const authority = chain instanceof AuthorityInspector ? chain : chain ? new AuthorityInspector(chain) : undefined;
  const [universe, exclusionIds, marketChange] = await Promise.all([
    loadCategory(src, categoryId),
    loadExclusionIds(src),
    overallMarket7dChange(src),
  ]);
  const heat = await categoryHeat(src, universe, marketChange);
  const base = {
    category: { id: universe.category.id, name: universe.category.name },
    basketUsd,
    solanaTokenCount: universe.solanaTokens.length,
    heat,
    thresholds: {
      universe: config.universe,
      safety: config.safety,
      authority: config.authority,
      exitTest: config.exitTest,
      weights: config.weights,
      heat: config.heat,
      riskometer: config.riskometer,
    },
    generatedAt: new Date(now).toISOString(),
  };
  if (!universe.eligible) {
    return {
      ...base,
      status: "ineligible",
      message: `category has ${universe.solanaTokens.length} Solana tokens; needs ${config.universe.minSolanaTokens}`,
      tokens: [],
      rejected: [],
      unallocatedWeight: 1,
      exitCost: null,
      riskometer: null,
    };
  }

  // 1. Safety gates
  const safety = await runSafety(src, universe.solanaTokens, { exclusionIds, now, authority });
  const rejected: RejectedToken[] = safety.filter((s) => !s.passed).map((s) => rejectedFrom(s, "safety", failureReasons(s)));

  // 2. Price history → volatility → quality
  const candidates: Candidate[] = [];
  await Promise.all(
    safety
      .filter((s) => s.passed)
      .map(async (s) => {
        const chart = await src.marketChart(s.token.coinId, W.historyDays).catch(() => null);
        const closes = chart ? dailySeries(chart.prices) : [];
        if (closes.length < 8) {
          rejected.push(rejectedFrom(s, "history", [`only ${closes.length} daily prices in the last ${W.historyDays}d`]));
          return;
        }
        const returns = logReturns(closes);
        const vol = annualizedVol(returns);
        candidates.push({ safety: s, returns, vol, quality: qualityScore(s.metrics, vol) });
      }),
  );
  candidates.sort((a, b) => b.quality.total - a.quality.total);

  // 3. Pick the top tokens, weight them, exit-test; replace failures and repeat.
  const queue = [...candidates];
  let selected = queue.splice(0, W.maxTokens);
  let weighting = inverseVolWeights([], basketUsd);
  const exits = new Map<string, ExitTestResult>();
  for (let round = 0; round < 25 && selected.length > 0; round++) {
    weighting = inverseVolWeights(
      selected.map((c) => ({
        id: c.safety.token.coinId,
        annualVol: c.vol,
        liquidityUsd: c.safety.metrics.bestPoolLiquidityUsd ?? 0,
        maxWeight: c.safety.metrics.authority?.maxWeight,
      })),
      basketUsd,
    );
    const results = await Promise.all(
      selected.map(async (c) => {
        const t = c.safety.token;
        const r = await exitTest(
          jup,
          t.mint,
          weighting.weights.get(t.coinId)! * basketUsd,
          t.market.current_price ?? 0,
          c.safety.metrics.decimals ?? 0,
          false,
          maxImpactFor(c.safety),
        );
        exits.set(t.coinId, r);
        return { c, r };
      }),
    );
    const failed = results.filter((x) => !x.r.passed);
    if (failed.length === 0) break;
    for (const { c, r } of failed) rejected.push(rejectedFrom(c.safety, "exit", [r.reason ?? "exit test failed"]));
    selected = selected.filter((c) => !failed.some((f) => f.c === c));
    selected.push(...queue.splice(0, W.maxTokens - selected.length));
  }
  for (const c of queue) {
    rejected.push(
      rejectedFrom(c.safety, "not_selected", [`passed all gates but ranked below the top ${W.maxTokens} by quality (score ${c.quality.total.toFixed(2)})`]),
    );
  }

  if (selected.length < W.minTokens) {
    return {
      ...base,
      status: "insufficient",
      message: `only ${selected.length} tokens passed every gate; a basket needs at least ${W.minTokens}`,
      tokens: [],
      rejected: [
        ...selected.map((c) => rejectedFrom(c.safety, "not_selected", [`basket not formed: fewer than ${W.minTokens} tokens passed`])),
        ...rejected,
      ],
      unallocatedWeight: 1,
      exitCost: null,
      riskometer: null,
    };
  }

  // 4. Stress quotes at 10x for the final basket.
  const tokens: BasketToken[] = await Promise.all(
    selected.map(async (c) => {
      const t = c.safety.token;
      const weight = weighting.weights.get(t.coinId)!;
      const positionUsd = weight * basketUsd;
      const maxImpact = maxImpactFor(c.safety);
      const exit = await exitTest(jup, t.mint, positionUsd, t.market.current_price ?? 0, c.safety.metrics.decimals ?? 0, true, maxImpact);
      const auth = c.safety.metrics.authority;
      const via = [auth?.mint, auth?.freeze].find((x) => x?.class === "MULTISIG" || x?.class === "BRIDGED")?.label;
      return {
        coinId: t.coinId,
        symbol: t.market.symbol.toUpperCase(),
        name: t.market.name,
        mint: t.mint,
        priceUsd: t.market.current_price ?? 0,
        weight,
        positionUsd,
        capBinding: weighting.caps.get(t.coinId)!.binding,
        authority: { label: auth?.label ?? "revoked", ...(via ? { via } : {}), ...(auth?.maxWeight != null ? { maxWeight: auth.maxWeight } : {}) },
        annualVolatility: c.vol,
        quality: c.quality,
        metrics: c.safety.metrics,
        checks: [
          ...c.safety.checks,
          {
            id: "exit_impact",
            name: `Exit price impact <= ${+(maxImpact * 100).toFixed(2)}%`,
            status: exit.passed ? "pass" : "fail",
            value: exit.quote.priceImpact != null ? `${(exit.quote.priceImpact * 100).toFixed(3)}%` : undefined,
            reason: exit.reason,
          },
        ],
        exit,
      };
    }),
  );
  tokens.sort((a, b) => b.weight - a.weight);

  const totalIn = tokens.reduce((s, t) => s + t.exit.quote.usdIn, 0);
  const totalOut = tokens.reduce((s, t) => s + (t.exit.quote.usdOut ?? 0), 0);
  const wImpact = tokens.reduce((s, t) => s + t.weight * (t.exit.quote.priceImpact ?? 0), 0);
  const stressed = tokens.filter((t) => t.exit.stress?.priceImpact != null);
  const stressIn = stressed.reduce((s, t) => s + t.exit.stress!.usdIn, 0);
  const stressOut = stressed.reduce((s, t) => s + (t.exit.stress!.usdOut ?? 0), 0);
  const stressW = stressed.reduce((s, t) => s + t.weight, 0);

  const risk = riskometer(
    tokens.map((t) => ({
      weight: t.weight,
      dailyReturns: candidates.find((c) => c.safety.token.coinId === t.coinId)!.returns,
      liquidityUsd: t.metrics.bestPoolLiquidityUsd ?? 0,
      stressImpact: t.exit.stress?.priceImpact ?? null,
    })),
  );

  return {
    ...base,
    status: "ok",
    tokens,
    rejected,
    unallocatedWeight: weighting.unallocated,
    exitCost: {
      totalUsdIn: totalIn,
      totalUsdOut: totalOut,
      basketExitCost: totalIn > 0 ? 1 - totalOut / totalIn : 0,
      weightedPriceImpact: wImpact,
      stressMultiplier: config.exitTest.stressMultiplier,
      stressWeightedPriceImpact: stressW > 0 ? stressed.reduce((s, t) => s + t.weight * t.exit.stress!.priceImpact!, 0) / stressW : null,
      stressBasketExitCost: stressIn > 0 ? 1 - stressOut / stressIn : null,
    },
    riskometer: risk,
  };
}
