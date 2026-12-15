/**
 * Heat diagnostics: raw inputs, component scores and the label each basketable theme gets
 * under every benchmark. Read-only; does not change config.
 *
 *   npm run heat -- [categoryId ...]   (default: the basketable themes)
 */
import { config } from "../config.js";
import { liveDeps } from "../context.js";
import { computeHeat } from "../engine/heat.js";
import { type HeatBenchmark, benchmark7dChange, categoryHeat, listNarratives } from "../engine/narratives.js";
import { loadCategory } from "../engine/universe.js";
import { pct, signedPct, table } from "./format.js";

const deps = liveDeps();
const BENCHMARKS: HeatBenchmark[] = ["global", "solana-ecosystem", "sol"];
const bench = Object.fromEntries(await Promise.all(BENCHMARKS.map(async (b) => [b, await benchmark7dChange(deps.src, b)] as const))) as Record<HeatBenchmark, number>;

const chart = await deps.src.globalMarketCapChart(7);
const pts = chart.market_cap_chart.market_cap;
const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");
console.log(`Benchmarks (7d): ${BENCHMARKS.map((b) => `${b} ${signedPct(bench[b])}`).join(" | ")}`);
console.log(`  global = /global/market_cap_chart?days=7: ${pts.length} points, ${day(pts[0]![0])} -> ${day(pts[pts.length - 1]![0])} UTC (first vs last point)`);
const H = config.heat;
const W = H.componentWeights;
console.log(
  `Temperature 0-100: smooth scores (0.5 = level with the benchmark) for 7d rel strength (scale ${H.relStrength7dPct}pp) x${W.relStrength}, ` +
    `24h rel strength (scale ${H.relStrength24hPct}pp) x${W.relStrength24h}, volume trend (scale ${H.volumeTrendScale}) x${W.volumeTrend}, breadth x${W.breadth}; ` +
    `one-coin x${H.oneCoinPenalty}. HOT >= ${H.bands.hot} (and rel > 0, breadth >= ${pct(H.hotMinBreadth, 0)}), WARM >= ${H.bands.warm}, else COOLING. ` +
    `Current benchmark: ${H.benchmark}\n`,
);

let ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!ids.length) ids = (await listNarratives(deps.src, { chain: deps.rpc })).narratives.map((n) => n.id);

const rows: string[][] = [];
const labels: string[][] = [];
for (const id of ids) {
  const u = await loadCategory(deps.src, id);
  const base = await categoryHeat(deps.src, u, bench.global);
  rows.push([
    id,
    String(base.tokensMeasured),
    signedPct(base.category7dChange),
    pct(base.breadth, 0),
    base.volumeTrend == null ? "—" : `${base.volumeTrend.toFixed(2)}x`,
    base.oneCoin.flagged ? `yes ${base.oneCoin.coinId} ${pct(base.oneCoin.shareOfGain, 0)}` : `no (${base.oneCoin.coinId ?? "—"} ${pct(base.oneCoin.shareOfGain, 0)})`,
    base.components.breadth.toFixed(2),
    base.components.volumeTrend.toFixed(2),
  ]);
  const per = BENCHMARKS.map((b) => computeHeat(u.solanaTokens.map((t) => t.market), bench[b], base.volumeTrend));
  labels.push([id, ...per.flatMap((h) => [`${signedPct(h.relativeStrength)} -> ${h.components.relStrength.toFixed(2)}`, `${h.temperature.toFixed(0)} ${h.label}`])]);
}
console.log("RAW INPUTS (benchmark-independent)");
console.log(table(["Category", "Tokens", "Sol 7d mcap", "Breadth", "Vol trend", "One-coin", "Breadth score", "Vol score"], rows));
console.log("\nRELATIVE STRENGTH -> SCORE, AND LABEL, PER BENCHMARK");
console.log(table(["Category", ...BENCHMARKS.flatMap((b) => [`rel vs ${b}`, `score/label (${b})`])], labels));
