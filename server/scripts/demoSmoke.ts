/**
 * End-to-end check of the devnet demo against real devnet, with a throwaway user wallet:
 * faucet -> build a basket buy (live Jupiter quotes) -> the user signs and sends -> portfolio.
 *
 *   npx tsx scripts/demoSmoke.ts [categoryId] [amountUsd]
 *
 * Treasury: DEVNET_TREASURY_SECRET, else server/.devnet-treasury.json (TREASURY_FILE to override).
 * The basket comes from the live API (API_URL, default the Render server).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { JupiterClient } from "../src/clients/jupiter.js";
import { SolanaRpcClient } from "../src/clients/solanaRpc.js";
import { config } from "../src/config.js";
import { DemoService, parseSecretKey } from "../src/demo/devnet.js";
import type { BasketResult } from "../src/engine/basket.js";
import { TtlCache } from "../src/lib/cache.js";

const API = (process.env.API_URL || "https://narrative-baskets.onrender.com").replace(/\/+$/, "");
const secret = process.env.DEVNET_TREASURY_SECRET
  ? parseSecretKey(process.env.DEVNET_TREASURY_SECRET)
  : Uint8Array.from(JSON.parse(readFileSync(process.env.TREASURY_FILE ?? join(import.meta.dirname, "..", ".devnet-treasury.json"), "utf8")) as number[]);

const cache = new TtlCache(null);
const devnet = new SolanaRpcClient(cache, process.env.DEVNET_RPC_URL || config.demo.rpcUrl);
const demo = await DemoService.create(secret, devnet, new JupiterClient(cache), new SolanaRpcClient(cache));
console.log("info", await demo.info());

let categoryId = process.argv[2];
if (!categoryId) {
  const n = (await (await fetch(`${API}/narratives`)).json()) as { narratives: { id: string }[] };
  categoryId = n.narratives[0]!.id;
}
const amountUsd = Number(process.argv[3] ?? 5);
const basket = (await (await fetch(`${API}/baskets/${categoryId}`)).json()) as BasketResult & { updatedAt: string };
console.log(`basket ${categoryId}: ${basket.tokens.map((t) => `${t.symbol} ${(t.weight * 100).toFixed(0)}%`).join(", ")}`);

const user = await Keypair.generate();
const owner = user.publicKey.toBase58();
console.log("user", owner);
console.log("faucet", await demo.faucet(owner));

const t0 = Date.now();
const built = await demo.buildBuy(basket, basket.updatedAt, { userPublicKey: owner, categoryId, amountUsd });
console.log(`built in ${Date.now() - t0} ms:`, built.legs.map((l) => `${l.amountOut} ${l.symbol} (${l.amountSource})`).join(", "), built.warnings);
const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, "base64"));
console.log(`tx ${tx.serialize().length} bytes, ${tx.message.header.numRequiredSignatures} signers`);
tx.addSignature(user.publicKey, await user.signBytes(tx.message.serialize()));
const sig = await devnet.sendTransaction(Buffer.from(tx.serialize()).toString("base64"));
await demo.confirm(sig);
console.log(`buy confirmed: https://solscan.io/tx/${sig}?cluster=devnet`);

console.log("portfolio", JSON.stringify(await demo.portfolio(owner, [], () => []), null, 2));
