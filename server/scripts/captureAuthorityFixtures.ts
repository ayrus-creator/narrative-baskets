/**
 * Record the Solana RPC responses needed to classify the mint/freeze authorities of a set of
 * real tokens into test/fixtures/rpc/authority-cases.json (public chain data only).
 *
 *   npx tsx scripts/captureAuthorityFixtures.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChainSource } from "../src/clients/types.js";
import { liveDeps } from "../src/context.js";
import { AuthorityInspector } from "../src/engine/authority.js";
import { resolveTokenAuthority } from "../src/engine/safety.js";

export const AUTHORITY_CASES = {
  RENDER: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", // both authorities PDAs of unverified programs
  WETH_WORMHOLE: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // Wormhole Token Bridge mint_signer
  AIXBT: "14zP2ToQ79XWvc7FQpm4bRnp9d6Mp1rFfsUW3gpLcRX", // Wormhole-wrapped project token
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // revoked meme
  ATH: "Dm5BxyMetG3Aq5PaG1BrG7rBYqEMtnkjvPNMExfacVk7", // single wallet holds mint + freeze
  GRASS: "Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs", // Squads v4 vault
  VIRTUAL: "3iQL8BFS2vE7mww4ehAqQHAsbmRNCrPxizWAT2Zfyr9y", // mint: SPL Token multisig 1-of-2; freeze: Squads v4 2-of-3 vault
  CGPT: "CCDfDXZxzZtkZLuhY48gyKdXc5KywqpR8xEVHHh8ck1G", // mint + freeze: SPL Token multisig 1-of-2
  DEGEN: "A7n89LqW67HJKzJkdWZa2xojuK4N5GBKHz3dfjATCZPz", // mint: SPL Token multisig 1-of-1
  CAT: "3joMReCCSESngJEpFLoKR2dNcChjSRCDtybQet5uSpse", // mint: SPL Token multisig 1-of-2
  RIO: "HELn8rSM1rp8vAjNH4NYXzX6FvCbwWMGqLfaMgiBnZFV", // mint: Token-2022 multisig 2-of-2
  HONEY: "4vMsoUT2BWatFweudnQM1xedRLfJgJ7hswhcpz4xgBTy", // freeze: SPL Token multisig 2-of-3; mint: data-less PDA
} as const;

const live = liveDeps();
const calls: Record<string, unknown> = {};
async function record<T>(key: string, load: () => Promise<T>): Promise<T> {
  const r = await load();
  calls[key] = r;
  return r;
}
const chain: ChainSource = {
  mintAuthorities: (m) => record(`mintAuthorities:${m}`, () => live.rpc.mintAuthorities(m)),
  accounts: (as) => Promise.all(as.map((a) => record(`account:${a}`, async () => (await live.rpc.accounts([a]))[0] ?? null))),
  signatures: (a, n) => record(`signatures:${a}:${n}`, () => live.rpc.signatures(a, n)),
  transactionAccountKeys: (s) => record(`txKeys:${s}`, () => live.rpc.transactionAccountKeys(s)),
  accountData: async (a) => {
    const r = await record(`data:${a}`, async () => {
      const d = await live.rpc.accountData(a);
      return d ? { owner: d.owner, data64: Buffer.from(d.data).toString("base64") } : null;
    });
    return r ? { owner: r.owner, data: Buffer.from(r.data64, "base64") } : null;
  },
};
const inspector = new AuthorityInspector(chain);
const results: Record<string, unknown> = {};
for (const [name, mint] of Object.entries(AUTHORITY_CASES)) {
  const a = await resolveTokenAuthority(mint, null, null, inspector);
  results[name] = { label: a.label, mint: a.mint.class, freeze: a.freeze.class };
  console.log(name, a.label, "|", a.mint.class, a.mint.detail, "|", a.freeze.class, a.freeze.detail);
}
const file = join(import.meta.dirname, "..", "test", "fixtures", "rpc", "authority-cases.json");
writeFileSync(file, JSON.stringify({ recordedAt: new Date().toISOString(), cases: AUTHORITY_CASES, calls }));
console.log(`wrote ${file}: ${Object.keys(calls).length} responses`);
