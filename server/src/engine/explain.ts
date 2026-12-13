import { config } from "../config.js";
import type { AuthorityInfo } from "./authority.js";
import type { ExitTestResult } from "./exitTest.js";
import type { CheckResult, TokenMetrics } from "./safety.js";

/**
 * Plain-English, one short sentence per check, for the app's factsheet.
 * Built from the technical checks and metrics (which stay in the API as they are).
 */

const S = config.safety;

const money = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`;
const pc = (f: number, d = 0) => `${(f * 100).toFixed(d)}%`;
const pc2 = (f: number) => (f < 0.0001 ? "less than 0.01%" : `${+(f * 100).toFixed(2)}%`);

function who(a: AuthorityInfo, power: "create new coins" | "freeze your coins"): string {
  const t = a.threshold;
  switch (a.class) {
    case "REVOKED":
      return `nobody can ${power} (revoked)`;
    case "BRIDGED":
      return power === "create new coins" ? `only the ${a.label} can create coins, when they are bridged in` : `only the ${a.label} can freeze coins`;
    case "MULTISIG":
      return `${t ? `${t.m} of ${t.n}` : "several"} signers of a ${a.label ?? "multisig"} must agree to ${power}`;
    case "SINGLE_WALLET":
      return t ? `one key can ${power} (${a.label} ${t.m}-of-${t.n})` : `one wallet can ${power}`;
    case "UNKNOWN_PROGRAM":
      return `a program we can't verify can ${power}${a.ownerProgramName ? ` (${a.ownerProgramName})` : ""}`;
    case "UNRESOLVED":
      return `we couldn't check who can ${power}`;
  }
}
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

function authoritySentence(c: CheckResult, m: TokenMetrics): string {
  const a = m.authority;
  if (!a) return c.status === "pass" ? "Nobody can create new coins or freeze wallets." : "We couldn't check who controls the coin.";
  if (a.mint.class === "REVOKED" && a.freeze.class === "REVOKED") return "Nobody can create new coins or freeze wallets (revoked).";
  let s = `${cap(who(a.mint, "create new coins"))}; ${who(a.freeze, "freeze your coins")}.`;
  if (c.status === "fail" && a.label === "multisig") s += " Multisig control needs every other check to pass with a wide margin, and this coin doesn't.";
  if (a.maxWeight != null && c.status === "pass") s += ` Its weight is capped at ${pc(a.maxWeight)}.`;
  return s;
}

const TOPIC: Record<string, string> = {
  authorities: "Who controls the coin",
  honeypot: "Honeypot check",
  liquidity: "Pool size",
  wash_trading: "Trading pattern",
  pool_age: "Trading history",
  holders: "Holder spread",
  exit_impact: "Selling cost",
};

function skippedSentence(c: CheckResult): string {
  const r = c.reason ?? "";
  const topic = TOPIC[c.id] ?? c.name;
  if (r.includes("failed market-level gates")) return `${topic}: not checked, because it already failed a basic check.`;
  if (r.includes("outside top")) return `${topic}: not checked; only the ${S.maxCandidatesForOnchainChecks} largest coins in a theme get on-chain checks.`;
  return `${topic}: not checked (${r}).`;
}

function sentence(c: CheckResult, m: TokenMetrics, exit?: ExitTestResult): string {
  if (c.status === "skipped") return skippedSentence(c);
  const ok = c.status === "pass";
  switch (c.id) {
    case "asset_type":
      return ok ? "It's a regular token, not a stablecoin, wrapped token or staking receipt." : `Left out: ${c.reason ?? "it's a stablecoin or wrapped token"}.`;
    case "volume_24h": {
      const v = m.volume24hUsd ?? 0;
      return ok ? `${money(v)} traded in the last 24 hours (minimum ${money(S.min24hVolumeUsd)}).` : `Only ${money(v)} traded in the last 24 hours (minimum ${money(S.min24hVolumeUsd)}).`;
    }
    case "fdv_mcap": {
      if (c.reason === "market cap unknown") return "Its market value isn't known.";
      if (c.value === "FDV not reported") return "No future coin unlocks are reported.";
      const r = m.fdvToMcap ?? 1;
      if (ok && r <= 1.01) return "Practically all coins are already in circulation (no big unlocks ahead).";
      return ok
        ? `If every coin were unlocked it would be worth ${r.toFixed(1)}x today's value (limit ${S.maxFdvToMarketCap}x).`
        : `Many coins are still locked: fully unlocked it would be worth ${r.toFixed(1)}x today's value (limit ${S.maxFdvToMarketCap}x).`;
    }
    case "authorities":
      return authoritySentence(c, m);
    case "honeypot":
      return ok ? "Not flagged as a coin you can buy but not sell (honeypot)." : "Flagged as a honeypot: you may not be able to sell it.";
    case "liquidity": {
      if (m.bestPoolLiquidityUsd == null) return "We found no trading pools for it.";
      return ok
        ? `Its biggest trading pool holds ${money(m.bestPoolLiquidityUsd)} (minimum ${money(S.minBestPoolLiquidityUsd)}).`
        : `Its biggest trading pool holds only ${money(m.bestPoolLiquidityUsd)} (minimum ${money(S.minBestPoolLiquidityUsd)}).`;
    }
    case "wash_trading": {
      if (!m.dexLiquidityUsd) return "We couldn't compare trading volume with pool size.";
      const r = (m.dexVolume24hUsd ?? 0) / m.dexLiquidityUsd;
      const amount = r < 1 ? `${pc(r)} of` : `${r.toFixed(1)}x`;
      return ok
        ? `Trading looks organic: a day's trading is ${amount} the money in its pools (limit ${S.maxVolumeToLiquidity}x).`
        : `Trading looks inflated: a day's trading is ${amount} the money in its pools (limit ${S.maxVolumeToLiquidity}x).`;
    }
    case "pool_age": {
      const d = m.oldestMajorPoolAgeDays;
      if (d == null) return "We couldn't tell how long it has traded.";
      return ok ? `Has traded for ${Math.round(d)} days (minimum ${S.minPoolAgeDays}).` : `Has traded for only ${Math.round(d)} days (minimum ${S.minPoolAgeDays}).`;
    }
    case "holders": {
      const h = m.top10HolderShare;
      if (h == null) return "We couldn't see who holds it.";
      return ok ? `Top 10 holders own ${pc(h)} (under ${pc(S.maxTop10HolderShare)}).` : `Top 10 holders own ${pc(h)} (${pc(S.maxTop10HolderShare)} or more).`;
    }
    case "exit_impact": {
      const q = exit?.quote;
      if (!q || q.priceImpact == null) return "There's no way to sell it for USDC right now.";
      return ok ? `Selling your share now costs ${pc2(q.priceImpact)}.` : `Selling your share now would cost ${pc2(q.priceImpact)}, above the limit.`;
    }
    default:
      return ok ? `${c.name}: passed.` : `${c.name}: failed (${c.reason ?? ""}).`;
  }
}

/** One short sentence per check, in check order, plus an optional closing note. */
export function plainReasons(checks: CheckResult[], metrics: TokenMetrics, opts: { exit?: ExitTestResult; note?: string } = {}): string[] {
  const out = checks.map((c) => sentence(c, metrics, opts.exit));
  if (opts.note) out.push(opts.note);
  return out;
}

/** [one coin, several coins] */
const FAILURE_PHRASE: Record<string, [string, string]> = {
  asset_type: ["is a stablecoin or wrapped token", "are stablecoins or wrapped tokens"],
  volume_24h: ["trades too little each day", "trade too little each day"],
  fdv_mcap: ["has too many coins still locked", "have too many coins still locked"],
  authorities: ["can still be minted or frozen by someone", "can still be minted or frozen by someone"],
  honeypot: ["is flagged as a honeypot", "are flagged as honeypots"],
  liquidity: ["has trading pools that are too small", "have trading pools that are too small"],
  wash_trading: ["shows inflated trading", "show inflated trading"],
  pool_age: ["hasn't traded long enough", "haven't traded long enough"],
  holders: ["is owned mostly by its top 10 holders", "are owned mostly by their top 10 holders"],
  exit_impact: ["would cost too much to sell", "would cost too much to sell"],
  not_evaluated: ["wasn't checked (only the largest coins get on-chain checks)", "weren't checked (only the largest coins get on-chain checks)"],
};

/** "12 coins trade too little each day." */
export function plainFailure(check: string, count: number): string {
  const p = FAILURE_PHRASE[check];
  const one = count === 1;
  return `${count} ${one ? "coin" : "coins"} ${p ? p[one ? 0 : 1] : `failed "${check}"`}.`;
}
