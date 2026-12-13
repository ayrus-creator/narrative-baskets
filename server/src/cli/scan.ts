import { config } from "../config.js";
import { liveDeps } from "../context.js";
import { AuthorityInspector } from "../engine/authority.js";
import { buildBasket } from "../engine/basket.js";
import { categoryExclusion } from "../engine/narratives.js";
import { renderBasket } from "./format.js";

const args = process.argv.slice(2);
const all = args.includes("--all");
const json = args.includes("--json");
const sizeArg = args.find((a) => a.startsWith("--size="));
const size = sizeArg ? Number(sizeArg.split("=")[1]) : config.exitTest.defaultBasketUsd;
const ids = args.filter((a) => !a.startsWith("--"));

if (!ids.length) {
  console.error("usage: npm run scan -- <categoryId> [more ids] [--size=100] [--all] [--json]");
  process.exit(1);
}

const deps = liveDeps();
const authority = new AuthorityInspector(deps.rpc);
for (const id of ids) {
  try {
    const ex = categoryExclusion(id);
    if (ex && !json) console.log(`\nnote: ${id} is blocklisted as a narrative (${ex.reason}); scanning anyway`);
    const b = await buildBasket(deps.src, deps.jup, id, size, Date.now(), authority);
    console.log(json ? JSON.stringify(b, null, 2) : renderBasket(b, all));
  } catch (e) {
    console.error(`${id}: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
console.error(`\n(${deps.cg.requestCount} CoinGecko requests, ${deps.rpc.requestCount} Solana RPC requests; the rest came from cache)`);
