import type { BasketResult } from "../engine/basket.js";
import type { HeatResult } from "../engine/heat.js";

export const pct = (f: number | null | undefined, d = 1) => (f == null ? "—" : `${(f * 100).toFixed(d)}%`);
export const signedPct = (f: number, d = 1) => `${f >= 0 ? "+" : ""}${(f * 100).toFixed(d)}%`;
export const usd = (n: number | null | undefined) =>
  n == null
    ? "—"
    : n >= 1e9
      ? `$${(n / 1e9).toFixed(2)}B`
      : n >= 1e6
        ? `$${(n / 1e6).toFixed(2)}M`
        : n >= 1e3
          ? `$${(n / 1e3).toFixed(0)}k`
          : `$${n.toFixed(2)}`;

/** Render rows as an aligned text table. The last column wraps at `maxLast` characters. */
export function table(headers: string[], rows: string[][], maxLast = 90): string {
  const wrapped: string[][] = [];
  for (const row of rows) {
    const last = row[row.length - 1] ?? "";
    const parts: string[] = [];
    let line = "";
    for (const word of last.split(" ")) {
      if ((line + " " + word).trim().length > maxLast && line) {
        parts.push(line);
        line = word;
      } else line = (line + " " + word).trim();
    }
    parts.push(line);
    parts.forEach((p, i) => wrapped.push(i === 0 ? [...row.slice(0, -1), p] : [...row.slice(0, -1).map(() => ""), p]));
  }
  const widths = headers.map((h, i) => Math.max(h.length, ...wrapped.map((r) => (r[i] ?? "").length)));
  const fmt = (r: string[]) => r.map((c, i) => c.padEnd(widths[i]!)).join("  ").trimEnd();
  return [fmt(headers), widths.map((w) => "-".repeat(w)).join("  "), ...wrapped.map(fmt)].join("\n");
}

export function heatLine(h: HeatResult): string {
  const one = h.oneCoin.flagged ? `YES (${h.oneCoin.coinId}, ${pct(h.oneCoin.shareOfGain, 0)} of gain)` : "no";
  return (
    `Heat ${h.label} (score ${h.score.toFixed(2)}) | Solana mcap 7d ${signedPct(h.category7dChange)} vs market ${signedPct(h.market7dChange)} ` +
    `(rel ${signedPct(h.relativeStrength)}) | breadth ${pct(h.breadth, 0)} | volume trend ${h.volumeTrend == null ? "—" : h.volumeTrend.toFixed(2) + "x"} | one-coin ${one}`
  );
}

/** Show the raw value next to a floored cost when the quote beat the reference price. */
const raw = (r: number | null) => (r != null && r < 0 ? ` (raw ${(r * 100).toFixed(2)}%: quote beat CoinGecko price)` : "");

export function renderBasket(b: BasketResult, showAllRejected = false): string {
  const out: string[] = [];
  out.push(`\n=== ${b.category.name} (${b.category.id}) === ${b.solanaTokenCount} Solana tokens | basket ${usd(b.basketUsd)}`);
  out.push(heatLine(b.heat));
  if (b.status !== "ok") {
    out.push(`Status: ${b.status.toUpperCase()} — ${b.message}`);
  } else {
    const r = b.riskometer!;
    out.push(`Riskometer: ${r.level} — ${r.reasons.join("; ")}`);
    const e = b.exitCost!;
    out.push(
      `Exit cost: ${usd(e.totalUsdIn)} -> ${usd(e.totalUsdOut)} USDC (${pct(e.basketExitCost, 2)}${raw(e.basketExitCostRaw)}, weighted impact ${pct(e.weightedPriceImpact, 3)}) | ` +
        `${e.stressMultiplier}x stress: impact ${pct(e.stressWeightedPriceImpact, 2)}, cost ${pct(e.stressBasketExitCost, 2)}${raw(e.stressBasketExitCostRaw)}` +
        (b.unallocatedWeight > 0.0001 ? ` | unallocated ${pct(b.unallocatedWeight)}` : ""),
    );
    out.push("\nINCLUDED");
    out.push(
      table(
        ["Token", "Weight", "Authority", "Position", "Vol(ann)", "Quality", "Best pool", "Pool age", "Top10", "Impact", "10x impact", "Route"],
        b.tokens.map((t) => [
          t.symbol,
          pct(t.weight) + (t.capBinding === "max_weight" ? "*" : t.capBinding === "pool_liquidity" ? "+" : t.capBinding === "authority" ? "^" : ""),
          t.authority.label + (t.authority.via ? ` (${t.authority.via})` : ""),
          usd(t.positionUsd),
          pct(t.annualVolatility, 0),
          t.quality.total.toFixed(2),
          usd(t.metrics.bestPoolLiquidityUsd),
          `${(t.metrics.oldestMajorPoolAgeDays ?? 0).toFixed(0)}d`,
          pct(t.metrics.top10HolderShare),
          pct(t.exit.quote.priceImpact, 3),
          pct(t.exit.stress?.priceImpact, 3),
          t.exit.quote.route.join(" > "),
        ]),
        40,
      ),
    );
    if (b.tokens.some((t) => t.capBinding)) out.push("  * capped at max weight   + capped at 0.5% of pool liquidity   ^ capped at 20% (bridged / multisig authority)");
  }

  const order = { exit: 0, not_selected: 1, history: 2, safety: 3 } as const;
  const rej = [...b.rejected].sort((a, c) => order[a.stage] - order[c.stage]);
  const limit = 30;
  const shown = showAllRejected ? rej : rej.slice(0, limit);
  out.push(`\nREJECTED (${rej.length})`);
  out.push(table(["Token", "Stage", "Reasons"], shown.map((r) => [r.symbol, r.stage, r.reasons.join("; ")])));
  const hidden = rej.slice(shown.length);
  if (hidden.length > 0) {
    const byGate = new Map<string, number>();
    for (const r of hidden) {
      const failed = r.checks.filter((c) => c.status === "fail").map((c) => c.id);
      for (const id of failed.length ? failed : ["not_evaluated"]) byGate.set(id, (byGate.get(id) ?? 0) + 1);
    }
    const summary = [...byGate.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
    out.push(`  + ${hidden.length} more (smaller market caps), failing: ${summary}. Pass --all to list them.`);
  }
  return out.join("\n");
}
