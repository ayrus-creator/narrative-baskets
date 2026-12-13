import { liveDeps } from "../context.js";
import { type NarrativeSummary, listNarratives } from "../engine/narratives.js";
import { pct, signedPct, table, usd } from "./format.js";

const limit = Number(process.argv.find((a) => a.startsWith("--top="))?.split("=")[1] ?? 25);
const deps = liveDeps();
const r = await listNarratives(deps.src, {
  onProgress: (d, t) => {
    if (process.stderr.isTTY) process.stderr.write(`\rscanning categories ${d}/${t}`);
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
const reasons = (n: NarrativeSummary) => n.marketGates.topFailureReasons.map((f) => `${f.check} ${f.count}`).join(", ");

console.log(
  `Overall market 7d: ${signedPct(r.marketChange7d)} | ${r.categoriesScanned} categories, ${r.eligibleCount} eligible | ` +
    `${r.narratives.length} basketable, ${r.hotNoSafeBasket.length} hot_no_safe_basket, ${r.omittedCount} omitted\n`,
);
console.log(`BASKETABLE NARRATIVES (>= 4 Solana tokens pass the market-level gates), hottest first`);
console.log(
  table(
    ["#", "Category", "Heat", "Score", "Sol 7d", "Rel", "Breadth", "Vol trend", "One-coin", "Pass/Sol", "Sol mcap", "Top tokens"],
    r.narratives.slice(0, limit).map((n, i) => [
      String(i + 1),
      n.id,
      ...heatCols(n),
      `${n.marketGates.passed}/${n.solanaTokenCount}`,
      usd(n.solanaMarketCapUsd),
      n.topSolanaTokens.join(","),
    ]),
  ),
);
console.log(`\nHOT, NO SAFE BASKET (flag hot_no_safe_basket: fewer than 4 tokens pass the market-level gates)`);
console.log(
  table(
    ["Category", "Heat", "Score", "Sol 7d", "Rel", "Breadth", "Vol trend", "One-coin", "Passed", "Failed", "Top failure reasons"],
    r.hotNoSafeBasket.map((n) => [n.id, ...heatCols(n), String(n.marketGates.passed), String(n.marketGates.failed), reasons(n)]),
  ),
);
console.error(`\n(${deps.cg.requestCount} CoinGecko requests; the rest came from cache)`);
