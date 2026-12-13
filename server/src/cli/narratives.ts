import { liveDeps } from "../context.js";
import { listNarratives } from "../engine/narratives.js";
import { pct, signedPct, table, usd } from "./format.js";

const limit = Number(process.argv.find((a) => a.startsWith("--top="))?.split("=")[1] ?? 25);
const deps = liveDeps();
const r = await listNarratives(deps.src, {
  onProgress: (d, t) => {
    if (process.stderr.isTTY) process.stderr.write(`\rscanning categories ${d}/${t}`);
  },
});
if (process.stderr.isTTY) process.stderr.write("\n");
console.log(`Overall market 7d: ${signedPct(r.marketChange7d)} | ${r.narratives.length} eligible of ${r.categoriesScanned} categories\n`);
console.log(
  table(
    ["#", "Category", "Heat", "Score", "Sol 7d", "Rel", "Breadth", "Vol trend", "One-coin", "Sol tokens", "Sol mcap", "Top tokens"],
    r.narratives.slice(0, limit).map((n, i) => [
      String(i + 1),
      n.id,
      n.heat.label,
      n.heat.score.toFixed(2),
      signedPct(n.heat.category7dChange),
      signedPct(n.heat.relativeStrength),
      pct(n.heat.breadth, 0),
      n.heat.volumeTrend == null ? "—" : `${n.heat.volumeTrend.toFixed(2)}x`,
      n.heat.oneCoin.flagged ? `yes:${n.heat.oneCoin.coinId}` : "no",
      String(n.solanaTokenCount),
      usd(n.solanaMarketCapUsd),
      n.topSolanaTokens.join(","),
    ]),
  ),
);
console.error(`\n(${deps.cg.requestCount} CoinGecko requests; the rest came from cache)`);
