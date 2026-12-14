/**
 * Devnet demo treasury: creates (or reuses) its keypair, airdrops devnet SOL to it, and prints the exact
 * value to paste into Render as DEVNET_TREASURY_SECRET.
 *
 *   npm run demo:treasury            # create or reuse server/.devnet-treasury.json, airdrop, print
 *   npm run demo:treasury -- --no-airdrop
 *
 * The keypair file is gitignored. It is devnet play money, but keep it out of git anyway: anyone holding
 * the key could mint the demo's tokens.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";
import { config } from "../src/config.js";

const FILE = process.env.TREASURY_FILE ?? join(import.meta.dirname, "..", ".devnet-treasury.json");
const RPC = process.env.DEVNET_RPC_URL || config.demo.rpcUrl;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const json = (await res.json().catch(() => ({ error: { message: `HTTP ${res.status}` } }))) as { result?: T; error?: { message: string } };
  if (json.error) throw new Error(json.error.message);
  return json.result as T;
}

const balance = async (address: string) => (await rpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }])).value / 1e9;

async function airdrop(address: string): Promise<boolean> {
  for (const sol of [2, 1, 0.5]) {
    try {
      const sig = await rpc<string>("requestAirdrop", [address, sol * 1e9, { commitment: "confirmed" }]);
      for (let i = 0; i < 30; i++) {
        const st = await rpc<{ value: Array<{ confirmationStatus?: string; err: unknown } | null> }>("getSignatureStatuses", [[sig]]);
        const s = st.value[0];
        if (s?.err) break;
        if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") {
          console.log(`  airdropped ${sol} SOL (${sig})`);
          return true;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch (e) {
      console.log(`  airdrop of ${sol} SOL refused: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return false;
}

async function main() {
  let kp: Keypair;
  if (existsSync(FILE)) {
    kp = await Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(FILE, "utf8")) as number[]));
    console.log(`Reusing the treasury in ${FILE}`);
  } else {
    kp = await Keypair.generate();
    writeFileSync(FILE, JSON.stringify([...kp.secretKey]), { mode: 0o600 });
    console.log(`Created a new treasury keypair: ${FILE} (gitignored)`);
  }
  const address = kp.publicKey.toBase58();
  console.log(`Treasury address: ${address}`);

  if (!process.argv.includes("--no-airdrop")) {
    console.log(`Requesting devnet SOL from ${RPC} ...`);
    const ok = await airdrop(address);
    if (!ok) {
      console.log("  The public devnet faucet is rate-limited and refused. Fund the treasury by hand instead:");
      console.log(`  open https://faucet.solana.com, paste ${address}, pick devnet, and request 5 SOL (sign in with GitHub for the higher limit).`);
    }
  }
  console.log(`Balance: ${await balance(address).catch(() => "unknown")} SOL (devnet). About 0.05 SOL is kept in reserve; each new user costs ~0.015 SOL in token-account rent.`);

  console.log(`
=== Paste this into Render ===
Dashboard -> narrative-baskets-api -> Environment -> Add Environment Variable
  Key:   DEVNET_TREASURY_SECRET
  Value: ${Buffer.from(kp.secretKey).toString("base64")}
Then "Save, rebuild, and deploy". The log should say: [demo] devnet demo on; treasury ${address}
==============================`);
}

await main();
