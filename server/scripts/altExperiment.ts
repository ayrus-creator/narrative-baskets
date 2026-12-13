/**
 * Can a basket swap be built WITHOUT address lookup tables? For each coin and each Jupiter `maxAccounts`
 * value, compile the /build result with and without its lookup tables and print the size (limit 1232).
 * Read-only: nothing is signed or sent.
 *
 *   npx tsx scripts/altExperiment.ts <taker> <mint>[,<mint>] [maxAccounts,...]
 */
import { JupiterBuildClient } from "../src/clients/jupiterBuild.js";
import { MAX_TX_BYTES, compileSwap } from "../src/swap/build.js";

const [taker, mints, max = "64,32,24,20,16,12"] = process.argv.slice(2);
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const jup = new JupiterBuildClient();
for (const mint of mints!.split(",")) {
  for (const m of max.split(",").map(Number)) {
    try {
      const b = await jup.build({ inputMint: USDC, outputMint: mint, amountRaw: 250_000n, taker: taker!, slippageBps: 100, maxAccounts: m });
      const withAlt = compileSwap(b, taker!, 200_000).serialize().length;
      let noAlt: string;
      try {
        const n = compileSwap({ ...b, addressesByLookupTableAddress: {} }, taker!, 200_000).serialize().length;
        noAlt = `${n} B${n <= MAX_TX_BYTES ? " FITS" : " too big"}`;
      } catch (e) {
        noAlt = `can't compile (${(e as Error).message.slice(0, 60)})`;
      }
      const accounts = new Set([...b.setupInstructions, b.swapInstruction, ...(b.cleanupInstruction ? [b.cleanupInstruction] : [])].flatMap((i) => [i.programId, ...i.accounts.map((a) => a.pubkey)])).size;
      console.log(`${mint.slice(0, 6)} maxAccounts=${m}: route ${b.routePlan.map((r) => r.swapInfo.label).join(" > ")}, ${accounts} accounts, out ${b.outAmount}, impact ${b.priceImpactPct}; with ALTs ${withAlt} B (${Object.keys(b.addressesByLookupTableAddress).length} ALTs), without: ${noAlt}`);
    } catch (e) {
      console.log(`${mint.slice(0, 6)} maxAccounts=${m}: ${(e as Error).message.slice(0, 150)}`);
    }
  }
}
