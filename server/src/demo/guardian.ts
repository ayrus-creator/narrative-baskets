import type { HeatLabel } from "../engine/heat.js";
import { shortReason } from "../engine/narratives.js";
import type { CheckResult } from "../engine/safety.js";
import type { Snapshot } from "../snapshot.js";

/**
 * What the latest snapshot says about coins and themes a demo user holds: each coin's price and whether it
 * still passes every safety check (and why not, in plain words); each theme's trend and whether it is still
 * buyable. Pure functions over the snapshot: no API calls.
 */

/** Rising / Steady / Fading (the API's HOT / WARM / COOLING). */
export const TREND: Record<HeatLabel, "Rising" | "Steady" | "Fading"> = { HOT: "Rising", WARM: "Steady", COOLING: "Fading" };

export interface CoinFailure {
  check: string;
  /** "pool too small" */
  short: string;
  /** The factsheet sentence: "Its biggest trading pool holds only $120k (minimum $250k)." */
  plain: string;
}

export interface CoinStatus {
  coinId: string;
  symbol: string;
  name: string;
  mint: string;
  priceUsd: number | null;
  /** 24-hour and 7-day price change (fractions), when known. */
  change24h?: number | null;
  change7d?: number | null;
  decimals: number | null;
  /** pass: in a basket or passing every check; fail: fails a safety check now; unknown: not in the latest scan. */
  status: "pass" | "fail" | "unknown";
  failures: CoinFailure[];
}

export interface ThemeStatus {
  id: string;
  name: string;
  trend: "Rising" | "Steady" | "Fading" | null;
  /** The theme's 7-day change minus Solana's (fraction). */
  vsSolana7d: number | null;
  buyable: boolean;
  /** Not buyable: in plain words why. */
  note?: string;
}

const failuresOf = (checks: CheckResult[], plain: string[]): CoinFailure[] =>
  checks.flatMap((c, i) => (c.status === "fail" ? [{ check: c.id, short: shortReason(c.id), plain: plain[i] ?? c.name }] : []));

/** Every coin in the snapshot (basket coins, rejected coins, watchlist coins), by mainnet mint. */
export function coinIndex(s: Snapshot): Map<string, CoinStatus> {
  const out = new Map<string, CoinStatus>();
  const put = (c: CoinStatus) => {
    const prev = out.get(c.mint);
    // A pass anywhere wins; otherwise keep the first failure seen; fill in a missing price.
    if (!prev || (prev.status !== "pass" && c.status === "pass")) out.set(c.mint, { ...c, priceUsd: c.priceUsd ?? prev?.priceUsd ?? null, change24h: c.change24h ?? prev?.change24h ?? null, change7d: c.change7d ?? prev?.change7d ?? null });
    else if (prev.priceUsd == null && c.priceUsd != null) prev.priceUsd = c.priceUsd;
  };
  for (const b of Object.values(s.baskets)) {
    for (const t of b.tokens) {
      put({ coinId: t.coinId, symbol: t.symbol, name: t.name, mint: t.mint, priceUsd: t.priceUsd, change24h: t.change24h ?? null, change7d: t.change7d ?? null, decimals: t.metrics.decimals ?? null, status: "pass", failures: [] });
    }
    for (const r of b.rejected) {
      const failures =
        r.stage === "history" ? [{ check: "history", short: shortReason("history"), plain: r.plain.at(-1) ?? "Not enough price history." }] : failuresOf(r.checks, r.plain);
      put({
        coinId: r.coinId,
        symbol: r.symbol,
        name: r.name,
        mint: r.mint,
        priceUsd: r.priceUsd ?? null,
        change24h: r.change24h ?? null,
        change7d: r.change7d ?? null,
        decimals: r.metrics.decimals ?? null,
        // not_selected: passed every check, just not picked.
        status: r.stage === "not_selected" || failures.length === 0 ? "pass" : "fail",
        failures,
      });
    }
  }
  for (const w of s.narratives.watchlist) {
    for (const c of w.coins ?? []) {
      put({ coinId: c.coinId, symbol: c.symbol, name: c.name, mint: c.mint, priceUsd: c.priceUsd, decimals: null, status: c.passed ? "pass" : "fail", failures: c.failures });
    }
  }
  return out;
}

export function themeStatus(s: Snapshot, id: string): ThemeStatus {
  const n = s.narratives;
  const listed = n.narratives.find((x) => x.id === id && !x.duplicate_of) ?? n.narratives.find((x) => x.id === id);
  const other = listed ?? n.noSafeBasket?.find((x) => x.id === id) ?? n.hotNoSafeBasket.find((x) => x.id === id) ?? n.watchlist.find((x) => x.id === id);
  if (!other) return { id, name: id, trend: null, vsSolana7d: null, buyable: false, note: "This theme is no longer tracked: too few of its coins pass the safety checks." };
  const base = { id, name: other.name, trend: TREND[other.heat.label], vsSolana7d: other.heat.relativeStrength };
  if (listed) return { ...base, buyable: true };
  return { ...base, buyable: false, note: other.reason ?? "Too few of its coins pass every safety check right now." };
}
