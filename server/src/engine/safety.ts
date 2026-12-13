import { config } from "../config.js";
import type {
  CgMarket,
  MarketDataSource,
  MintAccountSource,
  MintAuthorities,
  OnchainPools,
  OnchainTokenInfo,
  OnchainTopHolders,
} from "../clients/types.js";
import { excludedHolderReason } from "./knownAddresses.js";
import type { SolanaToken } from "./universe.js";

export type CheckStatus = "pass" | "fail" | "skipped";

export interface CheckResult {
  id: string;
  name: string;
  status: CheckStatus;
  /** Measured value, human readable. */
  value?: string;
  /** Why it failed or was skipped. */
  reason?: string;
}

export interface TokenMetrics {
  bestPoolLiquidityUsd?: number;
  bestPoolAddress?: string;
  dexVolume24hUsd?: number;
  dexLiquidityUsd?: number;
  oldestMajorPoolAgeDays?: number;
  top10HolderShare?: number;
  decimals?: number;
  fdvToMcap?: number;
  authoritySource?: { mint: AuthorityResolution["source"]; freeze: AuthorityResolution["source"] };
}

export interface SafetyResult {
  token: SolanaToken;
  passed: boolean;
  checks: CheckResult[];
  metrics: TokenMetrics;
}

const S = config.safety;
const DAY_MS = 86_400_000;

const usd = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(0)}`;
const pct = (f: number) => `${(f * 100).toFixed(1)}%`;
const num = (s: string | null | undefined) => {
  const n = s == null ? NaN : Number(s);
  return Number.isFinite(n) ? n : 0;
};

const pass = (id: string, name: string, value?: string): CheckResult => ({ id, name, status: "pass", value });
const fail = (id: string, name: string, reason: string, value?: string): CheckResult => ({ id, name, status: "fail", reason, value });
const skip = (id: string, name: string, reason: string): CheckResult => ({ id, name, status: "skipped", reason });

export const ONCHAIN_CHECKS: Array<[string, string]> = [
  ["authorities", "Mint & freeze authority revoked"],
  ["honeypot", "Not flagged as honeypot"],
  ["liquidity", `Best pool liquidity >= ${usd(S.minBestPoolLiquidityUsd)}`],
  ["wash_trading", `DEX volume/liquidity <= ${S.maxVolumeToLiquidity}`],
  ["pool_age", `Oldest major pool >= ${S.minPoolAgeDays}d`],
  ["holders", `Top-10 holders < ${pct(S.maxTop10HolderShare)}`],
];

/** Stablecoin / wrapped detection: exclusion-category membership, then name and price heuristics. */
export function excludedAssetReason(m: CgMarket, exclusionIds: Set<string>): string | null {
  if (exclusionIds.has(m.id)) return "in stablecoin/wrapped category";
  const text = `${m.id} ${m.name}`;
  if (/\b(wrapped|bridged)\b/i.test(text) || /^w[A-Z]/.test(m.name)) return "wrapped/bridged token";
  const looksUsd = /usd|eur|dai\b/i.test(`${m.symbol} ${m.name}`);
  if (looksUsd && m.current_price != null && Math.abs(m.current_price - 1) <= S.stablePriceBand) return "stablecoin";
  return null;
}

/** Gates that only need /coins/markets data (cheap; run for every Solana token). */
export function marketChecks(m: CgMarket, exclusionIds: Set<string>): { checks: CheckResult[]; fdvToMcap?: number } {
  const checks: CheckResult[] = [];
  const excluded = excludedAssetReason(m, exclusionIds);
  checks.push(excluded ? fail("asset_type", "Not a stablecoin/wrapped token", excluded) : pass("asset_type", "Not a stablecoin/wrapped token"));

  const vol = m.total_volume ?? 0;
  checks.push(
    vol >= S.min24hVolumeUsd
      ? pass("volume_24h", `24h volume >= ${usd(S.min24hVolumeUsd)}`, usd(vol))
      : fail("volume_24h", `24h volume >= ${usd(S.min24hVolumeUsd)}`, `24h volume ${usd(vol)} below ${usd(S.min24hVolumeUsd)}`, usd(vol)),
  );

  const mcap = m.market_cap ?? 0;
  const fdv = m.fully_diluted_valuation;
  let fdvToMcap: number | undefined;
  const fdvName = `FDV <= ${S.maxFdvToMarketCap}x market cap`;
  if (mcap <= 0) {
    checks.push(fail("fdv_mcap", fdvName, "market cap unknown"));
  } else if (fdv == null) {
    // No FDV reported means no known supply beyond circulating; treat as 1x.
    fdvToMcap = 1;
    checks.push(pass("fdv_mcap", fdvName, "FDV not reported"));
  } else {
    fdvToMcap = fdv / mcap;
    const v = `${fdvToMcap.toFixed(2)}x`;
    checks.push(fdvToMcap <= S.maxFdvToMarketCap ? pass("fdv_mcap", fdvName, v) : fail("fdv_mcap", fdvName, `FDV is ${v} market cap`, v));
  }
  return { checks, fdvToMcap };
}

/** Result of the RPC mint lookup: undefined when it was not needed. */
export type RpcMintLookup = { ok: true; account: MintAuthorities | null } | { ok: false; error: string } | undefined;

export type AuthorityState = "revoked" | "active" | "unknown";

export interface AuthorityResolution {
  state: AuthorityState;
  source: "coingecko" | "rpc" | "none";
  detail: string;
}

/** CoinGecko reports "no" (revoked) or "yes" (active); anything else (usually null) is ambiguous. */
export const isAmbiguousAuthority = (cg: string | null | undefined) => cg !== "no" && cg !== "yes";

/**
 * Resolve one authority. CoinGecko's "no"/"yes" is used as is; when it is
 * ambiguous the parsed mint account from Solana RPC is the source of truth
 * (null authority = revoked). Unknown only when both sources fail.
 */
export function resolveAuthority(kind: "mint" | "freeze", cg: string | null | undefined, rpc: RpcMintLookup): AuthorityResolution {
  if (cg === "no") return { state: "revoked", source: "coingecko", detail: "revoked (CoinGecko)" };
  if (cg === "yes") return { state: "active", source: "coingecko", detail: "active (CoinGecko)" };
  if (rpc?.ok && rpc.account) {
    const holder = kind === "mint" ? rpc.account.mintAuthority : rpc.account.freezeAuthority;
    return holder == null
      ? { state: "revoked", source: "rpc", detail: "revoked (RPC)" }
      : { state: "active", source: "rpc", detail: `active (RPC: ${holder})` };
  }
  const rpcWhy = rpc === undefined ? "not queried" : rpc.ok ? "account is not a mint" : rpc.error;
  return { state: "unknown", source: "none", detail: `unknown (CoinGecko: ${cg ?? "not reported"}; RPC: ${rpcWhy})` };
}

/** Gates that need onchain data. Pure: give it the API responses (and the RPC lookup if one was made). */
export function onchainChecks(
  info: OnchainTokenInfo | null,
  pools: OnchainPools | null,
  holders: OnchainTopHolders | null,
  now: number = Date.now(),
  rpc?: RpcMintLookup,
): { checks: CheckResult[]; metrics: TokenMetrics } {
  const checks: CheckResult[] = [];
  const metrics: TokenMetrics = {};
  const [authN, honeyN, liqN, washN, ageN, holdN] = ONCHAIN_CHECKS.map((c) => c[1]) as [string, string, string, string, string, string];

  // Authorities (CoinGecko first, RPC when ambiguous)
  const a = info?.data.attributes;
  const mintA = resolveAuthority("mint", a?.mint_authority, rpc);
  const freezeA = resolveAuthority("freeze", a?.freeze_authority, rpc);
  metrics.authoritySource = { mint: mintA.source, freeze: freezeA.source };
  const problems = [
    ...(mintA.state !== "revoked" ? [`mint authority ${mintA.detail}`] : []),
    ...(freezeA.state !== "revoked" ? [`freeze authority ${freezeA.detail}`] : []),
  ];
  const authValue = `mint ${mintA.detail}, freeze ${freezeA.detail}`;
  checks.push(problems.length ? fail("authorities", authN, problems.join("; "), authValue) : pass("authorities", authN, authValue));

  metrics.decimals = a?.decimals ?? (rpc?.ok ? rpc.account?.decimals : undefined) ?? undefined;
  if (!a) {
    checks.push(skip("honeypot", honeyN, "token info unavailable"));
  } else {
    const hp = String(a.is_honeypot ?? "unknown").toLowerCase();
    checks.push(hp === "yes" || hp === "true" ? fail("honeypot", honeyN, "flagged as honeypot") : pass("honeypot", honeyN, hp));
  }

  // Pools: liquidity, wash trading, age
  const poolList = pools?.data ?? [];
  if (poolList.length === 0) {
    checks.push(fail("liquidity", liqN, "no DEX pools found"));
    checks.push(skip("wash_trading", washN, "no DEX pools found"));
    checks.push(fail("pool_age", ageN, "no DEX pools found"));
  } else {
    const rows = poolList.map((p) => ({
      address: p.attributes.address,
      reserve: num(p.attributes.reserve_in_usd),
      vol24: num(p.attributes.volume_usd?.h24),
      createdAt: p.attributes.pool_created_at ? Date.parse(p.attributes.pool_created_at) : NaN,
    }));
    const best = rows.reduce((a, b) => (b.reserve > a.reserve ? b : a));
    metrics.bestPoolLiquidityUsd = best.reserve;
    metrics.bestPoolAddress = best.address;
    checks.push(
      best.reserve >= S.minBestPoolLiquidityUsd
        ? pass("liquidity", liqN, usd(best.reserve))
        : fail("liquidity", liqN, `best pool liquidity ${usd(best.reserve)} below ${usd(S.minBestPoolLiquidityUsd)}`, usd(best.reserve)),
    );

    const dexLiq = rows.reduce((s, r) => s + r.reserve, 0);
    const dexVol = rows.reduce((s, r) => s + r.vol24, 0);
    metrics.dexLiquidityUsd = dexLiq;
    metrics.dexVolume24hUsd = dexVol;
    if (dexLiq <= 0) {
      checks.push(fail("wash_trading", washN, "zero DEX liquidity"));
    } else {
      const ratio = dexVol / dexLiq;
      const v = ratio.toFixed(2);
      checks.push(
        ratio <= S.maxVolumeToLiquidity
          ? pass("wash_trading", washN, v)
          : fail("wash_trading", washN, `volume/liquidity ${v} > ${S.maxVolumeToLiquidity} (likely wash trading)`, v),
      );
    }

    const majorMin = Math.max(S.majorPoolMinLiquidityUsd, best.reserve * S.majorPoolMinShareOfBest);
    const major = rows.filter((r) => r.reserve >= majorMin && Number.isFinite(r.createdAt));
    if (major.length === 0) {
      checks.push(fail("pool_age", ageN, "no major pool with a known creation date"));
    } else {
      const oldest = Math.min(...major.map((r) => r.createdAt));
      const ageDays = (now - oldest) / DAY_MS;
      metrics.oldestMajorPoolAgeDays = ageDays;
      const v = `${ageDays.toFixed(0)}d`;
      checks.push(
        ageDays >= S.minPoolAgeDays
          ? pass("pool_age", ageN, v)
          : fail("pool_age", ageN, `oldest major pool is ${v} old (< ${S.minPoolAgeDays}d)`, v),
      );
    }
  }

  // Holder concentration
  const holderRows = holders?.data.attributes.holders ?? [];
  if (holderRows.length === 0) {
    checks.push(fail("holders", holdN, "top holder data unavailable"));
  } else {
    const poolAddrs = new Set(poolList.map((p) => p.attributes.address));
    const kept = holderRows
      .filter((h) => excludedHolderReason(h.address, h.label, poolAddrs) === null)
      .sort((a, b) => num(b.percentage) - num(a.percentage))
      .slice(0, 10);
    const share = kept.reduce((s, h) => s + num(h.percentage), 0) / 100;
    metrics.top10HolderShare = share;
    const excludedCount = holderRows.length - holderRows.filter((h) => excludedHolderReason(h.address, h.label, poolAddrs) === null).length;
    const v = `${pct(share)} (${excludedCount} pool/exchange/burn excluded)`;
    checks.push(
      share < S.maxTop10HolderShare
        ? pass("holders", holdN, v)
        : fail("holders", holdN, `top-10 holders own ${pct(share)} (>= ${pct(S.maxTop10HolderShare)})`, v),
    );
  }

  return { checks, metrics };
}

export interface SafetyRunOptions {
  exclusionIds: Set<string>;
  /** Used to read the mint account when CoinGecko's authority value is ambiguous. */
  rpc?: MintAccountSource;
  maxCandidates?: number;
  now?: number;
}

/**
 * Run every gate. Market-level gates run for all tokens; onchain gates run for the
 * top `maxCandidates` (by market cap) that passed the market gates.
 */
export async function runSafety(src: MarketDataSource, tokens: SolanaToken[], opts: SafetyRunOptions): Promise<SafetyResult[]> {
  const maxCandidates = opts.maxCandidates ?? S.maxCandidatesForOnchainChecks;
  const sorted = [...tokens].sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0));
  let onchainBudget = maxCandidates;

  const results: SafetyResult[] = [];
  const pending: Promise<void>[] = [];
  for (const token of sorted) {
    const { checks, fdvToMcap } = marketChecks(token.market, opts.exclusionIds);
    const result: SafetyResult = { token, passed: false, checks, metrics: { fdvToMcap } };
    results.push(result);
    const marketOk = checks.every((c) => c.status === "pass");
    if (!marketOk || onchainBudget <= 0) {
      const why = !marketOk ? "failed market-level gates" : `outside top ${maxCandidates} candidates by market cap`;
      for (const [id, name] of ONCHAIN_CHECKS) result.checks.push(skip(id, name, why));
      continue;
    }
    onchainBudget--;
    pending.push(
      (async () => {
        const [info, pools, holders] = await Promise.all([
          src.tokenInfo(token.mint).catch(() => null),
          src.tokenPools(token.mint).catch(() => null),
          src.topHolders(token.mint, S.holdersToFetch).catch(() => null),
        ]);
        const attrs = info?.data.attributes;
        let rpcLookup: RpcMintLookup;
        if (opts.rpc && (isAmbiguousAuthority(attrs?.mint_authority) || isAmbiguousAuthority(attrs?.freeze_authority))) {
          rpcLookup = await opts.rpc
            .mintAuthorities(token.mint)
            .then((account) => ({ ok: true as const, account }))
            .catch((e: Error) => ({ ok: false as const, error: e.message.slice(0, 120) }));
        }
        const oc = onchainChecks(info, pools, holders, opts.now, rpcLookup);
        result.checks.push(...oc.checks);
        Object.assign(result.metrics, oc.metrics);
        result.passed = result.checks.every((c) => c.status === "pass");
      })(),
    );
  }
  await Promise.all(pending);
  return results;
}

export function failureReasons(r: SafetyResult): string[] {
  const failed = r.checks.filter((c) => c.status === "fail").map((c) => c.reason ?? c.name);
  if (failed.length) return failed;
  const skipped = r.checks.find((c) => c.status === "skipped");
  return skipped ? [`not evaluated: ${skipped.reason}`] : [];
}
