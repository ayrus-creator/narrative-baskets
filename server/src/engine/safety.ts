import { config } from "../config.js";
import type {
  CgMarket,
  MarketDataSource,
  OnchainPools,
  OnchainTokenInfo,
  OnchainTopHolders,
} from "../clients/types.js";
import { type AuthorityInfo, type AuthorityInspector, type AuthorityLabel, combinedLabel } from "./authority.js";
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
  volume24hUsd?: number;
  authority?: TokenAuthority;
}

/** Who holds each authority, and what that means for the basket. */
export interface TokenAuthority {
  mint: AuthorityInfo;
  freeze: AuthorityInfo;
  /** null when either authority is in a rejecting class. */
  label: AuthorityLabel | null;
  /** Per-token weight cap (BRIDGED / MULTISIG), if any. */
  maxWeight?: number;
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
  ["authorities", "Mint & freeze authority revoked, bridged or multisig"],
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
export function marketChecks(m: CgMarket, exclusionIds: Set<string>): { checks: CheckResult[]; fdvToMcap?: number; volume24hUsd: number } {
  const checks: CheckResult[] = [];
  let volume = 0;
  const excluded = excludedAssetReason(m, exclusionIds);
  checks.push(excluded ? fail("asset_type", "Not a stablecoin/wrapped token", excluded) : pass("asset_type", "Not a stablecoin/wrapped token"));

  const vol = m.total_volume ?? 0;
  volume = vol;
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
  return { checks, fdvToMcap, volume24hUsd: volume };
}

const A = config.authority;

const cgRevoked = (kind: string): AuthorityInfo => ({ class: "REVOKED", address: null, source: "coingecko", detail: `${kind} revoked (CoinGecko)` });
const unresolved = (kind: string, why: string): AuthorityInfo => ({ class: "UNRESOLVED", address: null, source: "none", detail: `${kind} ${why}` });

export function tokenAuthority(mint: AuthorityInfo, freeze: AuthorityInfo): TokenAuthority {
  const label = combinedLabel(mint, freeze);
  const maxWeight = label === "multisig" ? A.maxWeightMultisig : label === "bridged" ? A.maxWeightBridged : undefined;
  return { mint, freeze, label, ...(maxWeight != null ? { maxWeight } : {}) };
}

/** CoinGecko alone: "no" is REVOKED; anything else is UNRESOLVED (it does not say who holds it). */
export function authorityFromCoinGecko(cgMint: string | null | undefined, cgFreeze: string | null | undefined): TokenAuthority {
  const r = (kind: string, cg: string | null | undefined) =>
    cg === "no" ? cgRevoked(kind) : unresolved(kind, `holder unknown (CoinGecko: ${cg ?? "not reported"}; RPC not available)`);
  return tokenAuthority(r("mint", cgMint), r("freeze", cgFreeze));
}

/**
 * Work out who holds the mint and freeze authority.
 * CoinGecko "no" for both is trusted (no RPC). Otherwise the mint account is read over RPC and
 * each authority address is classified (CoinGecko "yes" says nothing about *who* holds it, and
 * is sometimes stale). Without RPC, anything but "no" is UNRESOLVED.
 */
export async function resolveTokenAuthority(
  mintAddress: string,
  cgMint: string | null | undefined,
  cgFreeze: string | null | undefined,
  inspector?: AuthorityInspector,
): Promise<TokenAuthority> {
  if (!inspector || (cgMint === "no" && cgFreeze === "no")) return authorityFromCoinGecko(cgMint, cgFreeze);
  let account;
  try {
    account = await inspector.chain.mintAuthorities(mintAddress);
  } catch (e) {
    const why = `unresolved (RPC: ${(e as Error).message.slice(0, 100)})`;
    return tokenAuthority(cgMint === "no" ? cgRevoked("mint") : unresolved("mint", why), cgFreeze === "no" ? cgRevoked("freeze") : unresolved("freeze", why));
  }
  if (!account) return tokenAuthority(unresolved("mint", "unresolved (RPC: account is not a mint)"), unresolved("freeze", "unresolved (RPC: account is not a mint)"));
  const classify = async (kind: string, addr: string | null): Promise<AuthorityInfo> => {
    try {
      const info = await inspector.classify(addr);
      return { ...info, detail: `${kind} ${info.detail}` };
    } catch (e) {
      return { ...unresolved(kind, `unresolved (RPC: ${(e as Error).message.slice(0, 100)})`), address: addr };
    }
  };
  return tokenAuthority(await classify("mint", account.mintAuthority), await classify("freeze", account.freezeAuthority));
}

function authorityCheck(auth: TokenAuthority, name: string): CheckResult {
  const value = `${auth.mint.detail}; ${auth.freeze.detail}`;
  if (!auth.label) {
    const bad = [auth.mint, auth.freeze].filter((x) => x.class === "SINGLE_WALLET" || x.class === "UNKNOWN_PROGRAM" || x.class === "UNRESOLVED");
    return fail("authorities", name, bad.map((x) => `${x.class}: ${x.detail}`).join("; "), value);
  }
  return pass("authorities", name, `${auth.label.toUpperCase()}: ${value}`);
}

/**
 * For a MULTISIG token: gates that pass but without the required margin (empty when every gate
 * clears its threshold by `multisigMargin`).
 */
export function marginShortfalls(m: TokenMetrics, margin: number = A.multisigMargin): string[] {
  const out: string[] = [];
  const atLeast = (label: string, v: number | undefined, min: number, fmt: (n: number) => string) => {
    if (v == null || v < min * margin) out.push(`${label} ${v == null ? "unknown" : fmt(v)} < ${fmt(min * margin)}`);
  };
  const atMost = (label: string, v: number | undefined, max: number, fmt: (n: number) => string) => {
    if (v == null || v > max / margin) out.push(`${label} ${v == null ? "unknown" : fmt(v)} > ${fmt(max / margin)}`);
  };
  atLeast("24h volume", m.volume24hUsd, S.min24hVolumeUsd, usd);
  atMost("FDV/mcap", m.fdvToMcap, S.maxFdvToMarketCap, (n) => `${n.toFixed(2)}x`);
  atLeast("best pool", m.bestPoolLiquidityUsd, S.minBestPoolLiquidityUsd, usd);
  atMost("volume/liquidity", m.dexLiquidityUsd ? (m.dexVolume24hUsd ?? 0) / m.dexLiquidityUsd : undefined, S.maxVolumeToLiquidity, (n) => n.toFixed(2));
  atLeast("pool age", m.oldestMajorPoolAgeDays, S.minPoolAgeDays, (n) => `${n.toFixed(0)}d`);
  atMost("top-10 holders", m.top10HolderShare, S.maxTop10HolderShare, pct);
  return out;
}

/** Fail the authorities check of a MULTISIG token whose other gates pass without margin. */
export function applyMultisigMargin(r: SafetyResult): void {
  if (r.metrics.authority?.label !== "multisig" || !r.checks.every((c) => c.status === "pass")) return;
  const short = marginShortfalls(r.metrics);
  if (short.length === 0) return;
  const i = r.checks.findIndex((c) => c.id === "authorities");
  const c = r.checks[i]!;
  r.checks[i] = fail(c.id, c.name, `multisig authority needs every gate to pass with a ${A.multisigMargin}x margin: ${short.join("; ")}`, c.value);
  r.passed = false;
}

/** Gates that need onchain data. Pure: give it the API responses (and the RPC lookup if one was made). */
export function onchainChecks(
  info: OnchainTokenInfo | null,
  pools: OnchainPools | null,
  holders: OnchainTopHolders | null,
  now: number = Date.now(),
  authority?: TokenAuthority,
  rpcDecimals?: number,
): { checks: CheckResult[]; metrics: TokenMetrics } {
  const checks: CheckResult[] = [];
  const metrics: TokenMetrics = {};
  const [authN, honeyN, liqN, washN, ageN, holdN] = ONCHAIN_CHECKS.map((c) => c[1]) as [string, string, string, string, string, string];

  // Authorities: who holds them (resolved before this pure function runs; CoinGecko alone otherwise)
  const a = info?.data.attributes;
  const auth = authority ?? authorityFromCoinGecko(a?.mint_authority, a?.freeze_authority);
  metrics.authority = auth;
  checks.push(authorityCheck(auth, authN));

  metrics.decimals = a?.decimals ?? rpcDecimals ?? undefined;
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
  /** Reads mint accounts and classifies who holds each authority. */
  authority?: AuthorityInspector;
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
    const { checks, fdvToMcap, volume24hUsd } = marketChecks(token.market, opts.exclusionIds);
    const result: SafetyResult = { token, passed: false, checks, metrics: { fdvToMcap, volume24hUsd } };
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
        const authority = await resolveTokenAuthority(token.mint, attrs?.mint_authority, attrs?.freeze_authority, opts.authority);
        const rpcDecimals = opts.authority ? await opts.authority.chain.mintAuthorities(token.mint).then((x) => x?.decimals, () => undefined) : undefined;
        const oc = onchainChecks(info, pools, holders, opts.now, authority, attrs?.decimals == null ? rpcDecimals : undefined);
        result.checks.push(...oc.checks);
        Object.assign(result.metrics, oc.metrics);
        result.passed = result.checks.every((c) => c.status === "pass");
        applyMultisigMargin(result);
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
