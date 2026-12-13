import { liveDeps } from "../context.js";
import { type NarrativeSummary, listNarratives } from "../engine/narratives.js";
import { pct, signedPct, table } from "./format.js";

const limit = Number(process.argv.find((a) => a.startsWith("--top="))?.split("=")[1] ?? 25);
const showAll = process.argv.includes("--all");
const deps = liveDeps();
const r = await listNarratives(deps.src, {
  chain: deps.rpc,
  scanExcluded: true,
  onProgress: (phase, d, t) => {
    if (process.stderr.isTTY) process.stderr.write(`\r${phase === "categories" ? "scanning categories" : "gating eligible categories"} ${d}/${t}   `);
  },
});
if (process.stderr.isTTY) process.stderr.write("\n");

const heatCols = (n: NarrativeSummary) => [
  n.heat.label,
  n.heat.score.toFixed(2),
  signedPct(n.heat.category7dChange),
  signedPct(n.heat.relativeStrength),
  pct(n.heat.breadth, 0),
  n.heat.volumeTrend == null ? "—" : `${n.heat.volumeTrend.toFixed(2)}x`,
  n.heat.oneCoin.flagged ? `yes:${n.heat.oneCoin.coinId}` : "no",
];
const reasons = (n: NarrativeSummary) => n.gates.topFailureReasons.map((f) => `${f.check} ${f.count}`).join(", ");
const capped = (n: NarrativeSummary) => {
  const b = n.gates.passedBy;
  return [b.bridged ? `${b.bridged} bridged` : "", b.multisig ? `${b.multisig} multisig` : ""].filter(Boolean).join(", ") || "—";
};

// Excluded categories, grouped by reason
const byReason = new Map<string, string[]>();
for (const e of r.excluded) byReason.set(e.reason, [...(byReason.get(e.reason) ?? []), e.eligible ? `${e.id}*` : e.id]);
console.log(`EXCLUDED BY BLOCKLIST: ${r.excluded.length} categories (${r.excluded.filter((e) => e.eligible).length} of them otherwise eligible, marked *)`);
for (const [reason, ids] of [...byReason.entries()].sort((a, b) => b[1].length - a[1].length)) {
  const eligibleIds = ids.filter((i) => i.endsWith("*"));
  const shown = eligibleIds.length ? eligibleIds.join(" ") : "";
  console.log(`  ${reason} — ${ids.length}${shown ? `: ${shown}` : ""}`);
}

console.log(
  `\nOverall market 7d: ${signedPct(r.marketChange7d)} | ${r.categoriesScanned} categories, ${r.excluded.length} blocklisted, ${r.eligibleCount} eligible | ` +
    `${r.narratives.length} basketable (${r.duplicateCount} duplicate), ${r.hotNoSafeBasket.length} hot_no_safe_basket, ${r.watchlist.length} watchlist, ${r.omittedCount} omitted\n`,
);
const shown = r.narratives.filter((n) => showAll || !n.duplicate_of);
const basketStr = (n: NarrativeSummary) => (n.basket ? n.basket.tokens.map((t) => `${t.symbol} ${(t.weight * 100).toFixed(0)}`).join(", ") : "—");
console.log(`BASKETABLE NARRATIVES (>= 4 Solana tokens pass every non-quote gate, authority included), hottest first${showAll ? "" : "; duplicates hidden (--all to show)"}`);
console.log(
  table(
    ["#", "Category", "Heat", "Score", "Sol 7d", "Rel", "Breadth", "Vol trend", "One-coin", "Pass/Sol", "Capped", "Duplicate of", "Basket (pre-quote, %)"],
    shown.slice(0, limit).map((n, i) => [
      String(i + 1),
      n.id,
      ...heatCols(n),
      `${n.gates.passed}/${n.solanaTokenCount}`,
      capped(n),
      n.duplicate_of ? `${n.duplicate_of} (${pct(n.sharedWeight, 0)})` : "—",
      basketStr(n),
    ]),
  ),
);
if (!showAll && r.duplicateCount) {
  console.log(`\nHidden duplicates: ${r.narratives.filter((n) => n.duplicate_of).map((n) => `${n.id} -> duplicate_of ${n.duplicate_of} (${pct(n.sharedWeight, 0)} shared weight)`).join("; ")}`);
}
console.log(`\nHOT, NO SAFE BASKET (flag hot_no_safe_basket: fewer than 4 tokens pass every non-quote gate)`);
console.log(
  table(
    ["Category", "Heat", "Score", "Sol 7d", "Rel", "Breadth", "Vol trend", "One-coin", "Passed", "Failed", "Top failure reasons"],
    r.hotNoSafeBasket.map((n) => [n.id, ...heatCols(n), String(n.gates.passed), String(n.gates.failed), reasons(n)]),
  ),
);
console.log(`\nWATCHLIST (2-3 tokens pass every non-quote gate; a basket needs ${r.watchlist[0]?.needed ?? 4}; not buyable)`);
console.log(
  table(
    ["Category", "Heat", "Score", "Passing", "Passed/needed", "Top failure reasons of the others"],
    r.watchlist.map((n) => [n.id, n.heat.label, n.heat.score.toFixed(2), (n.passingTokens ?? []).join(", "), `${n.gates.passed}/${n.needed}`, reasons(n)]),
  ),
);
console.error(`\n(${deps.cg.requestCount} CoinGecko requests, ${deps.rpc.requestCount} Solana RPC requests; the rest came from cache)`);
