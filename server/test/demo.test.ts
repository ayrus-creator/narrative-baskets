import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey, SystemProgram, VersionedTransaction } from "@solana/web3.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { JupiterQuote, QuoteSource, SignatureStatus } from "../src/clients/types.js";
import { config } from "../src/config.js";
import { type DemoChain, DemoError, DemoService, parseSecretKey } from "../src/demo/devnet.js";
import {
  ATA_PROGRAM,
  METADATA_INITIALIZE_DISCRIMINATOR,
  MINT_WITH_POINTER_LEN,
  TOKEN_2022_PROGRAM,
  associatedTokenAddress,
  createMintInstructions,
  metadataExtensionLen,
} from "../src/demo/spl.js";
import { type BasketResult, buildBasket } from "../src/engine/basket.js";
import { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

const d = fixtureDeps("solana-meme-coins");
const CATEGORY = "solana-meme-coins";
const BLOCKHASH = new PublicKey(createHash("sha256").update("devnet-blockhash").digest()).toBase58();
let basket: BasketResult;
let secret: Uint8Array;
let user: Keypair;
beforeAll(async () => {
  basket = await buildBasket(d.src, d.jup, CATEGORY, d.fx.basketUsd, Date.parse(d.fx.recordedAt), d.rpc);
  secret = (await Keypair.fromSeed(createHash("sha256").update("treasury").digest())).secretKey;
  user = await Keypair.fromSeed(createHash("sha256").update("demo-user").digest());
});

/** A devnet stand-in: token balances per owner, accounts that exist, and every transaction sent. */
function fakeChain(o: { usdc?: (owner: string) => bigint; lamports?: bigint; simErr?: boolean } = {}) {
  const existing = new Set<string>();
  const sent: VersionedTransaction[] = [];
  let usdcMint = "";
  const chain: DemoChain = {
    async latestBlockhash() {
      return { blockhash: BLOCKHASH, lastValidBlockHeight: 1234 };
    },
    async exists(addresses) {
      return addresses.map((a) => existing.has(a));
    },
    async simulate() {
      return o.simErr ? { err: { InstructionError: [1, { Custom: 1 }] }, unitsConsumed: 0, logs: ["Program log: Error: insufficient funds"] } : { err: null, unitsConsumed: 50_000, logs: [] };
    },
    async sendTransaction(b64) {
      const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
      sent.push(tx);
      // A createAccount creates its new account (the mint).
      const keys = tx.message.staticAccountKeys;
      for (const ix of tx.message.compiledInstructions) {
        if (keys[ix.programIdIndex]!.equals(SystemProgram.programId)) existing.add(keys[ix.accountKeyIndexes[1]!]!.toBase58());
      }
      return `sig${sent.length}`.padEnd(88, "1");
    },
    async signatureStatuses(signatures): Promise<SignatureStatus[]> {
      return signatures.map((signature) => ({ signature, confirmationStatus: "confirmed", err: null }));
    },
    async minimumBalance(size) {
      return size * 6960;
    },
    async lamports() {
      return o.lamports ?? 5_000_000_000n;
    },
    async tokenAccounts(owner) {
      return usdcMint ? [{ mint: usdcMint, raw: o.usdc?.(owner) ?? 0n, decimals: 6 }] : [];
    },
  };
  return { chain, sent, existing, setUsdcMint: (m: string) => (usdcMint = m) };
}

/** Jupiter stand-in: 1,000 base units of the coin per base unit of USDC; `fails` mints throw. */
function fakeJup(fails: string[] = []): QuoteSource & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async quote(inputMint, outputMint, amountRaw): Promise<JupiterQuote> {
      calls.push(`${inputMint}>${outputMint}:${amountRaw}`);
      if (fails.includes(outputMint)) throw new Error("HTTP 400");
      return {
        inputMint,
        inAmount: amountRaw.toString(),
        outputMint,
        outAmount: (amountRaw * 1000n).toString(),
        otherAmountThreshold: "0",
        swapMode: "ExactIn",
        slippageBps: 50,
        priceImpactPct: "0.001",
        routePlan: [{ swapInfo: { ammKey: "x", label: "Raydium" }, percent: 100 }],
      };
    },
  };
}

async function service(o: Parameters<typeof fakeChain>[0] = {}, fails: string[] = []) {
  const f = fakeChain(o);
  const jup = fakeJup(fails);
  const demo = await DemoService.create(secret, f.chain, jup, d.rpc, () => {});
  f.setUsdcMint((await demo.devnetMint("USDC")).toBase58());
  return { demo, jup, ...f };
}

/** Data of each instruction in a legacy transaction, with its program and account keys. */
function instructions(tx: VersionedTransaction) {
  const keys = tx.message.staticAccountKeys;
  return tx.message.compiledInstructions.map((ix) => ({
    program: keys[ix.programIdIndex]!.toBase58(),
    accounts: ix.accountKeyIndexes.map((i) => keys[i]!.toBase58()),
    data: Buffer.from(ix.data),
  }));
}

describe("parseSecretKey", () => {
  it("reads a JSON array, base64 and base58", () => {
    expect(parseSecretKey(JSON.stringify([...secret]))).toEqual(secret);
    expect(parseSecretKey(Buffer.from(secret).toString("base64"))).toEqual(secret);
    // base58 of the 64 bytes (a wallet export).
    const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = BigInt(`0x${Buffer.from(secret).toString("hex")}`);
    let s = "";
    while (n > 0n) {
      s = B58[Number(n % 58n)] + s;
      n /= 58n;
    }
    expect(parseSecretKey(s)).toEqual(secret);
    expect(() => parseSecretKey("AAAA")).toThrow(/64-byte/);
  });
});

describe("Token-2022 encodings", () => {
  it("metadata initialize discriminator and the realloc size", () => {
    expect(METADATA_INITIALIZE_DISCRIMINATOR.toString("hex")).toBe("d2e11ea258b84d8d");
    // 4 + 32 + 32 + (4+13) + (4+3) + (4+0) + 4
    expect(metadataExtensionLen({ name: "Nosana (demo)", symbol: "NOS", uri: "" })).toBe(100);
  });

  it("creates the mint: pointer before InitializeMint2, metadata after", () => {
    const a = new PublicKey(createHash("sha256").update("a").digest());
    const m = new PublicKey(createHash("sha256").update("m").digest());
    const ixs = createMintInstructions(a, m, a, 6, { name: "X (demo)", symbol: "X", uri: "" }, 1);
    expect(ixs.map((i) => i.programId.toBase58())).toEqual([SystemProgram.programId.toBase58(), ...Array(3).fill(TOKEN_2022_PROGRAM.toBase58())]);
    expect([...ixs[1]!.data.subarray(0, 2)]).toEqual([39, 0]);
    expect(ixs[2]!.data[0]).toBe(20);
    expect(ixs[2]!.data[1]).toBe(6);
    expect(ixs[2]!.data.length).toBe(35);
    expect(Buffer.from(ixs[3]!.data.subarray(0, 8)).toString("hex")).toBe(METADATA_INITIALIZE_DISCRIMINATOR.toString("hex"));
    expect(MINT_WITH_POINTER_LEN).toBe(234);
  });
});

describe("DemoService", () => {
  it("derives the same mock mint for a coin every time, distinct per coin", async () => {
    const a = await service();
    const b = await service();
    const t = basket.tokens[0]!.mint;
    expect((await a.demo.devnetMint(t)).toBase58()).toBe((await b.demo.devnetMint(t)).toBase58());
    expect((await a.demo.devnetMint(t)).toBase58()).not.toBe((await a.demo.devnetMint(basket.tokens[1]!.mint)).toBase58());
  });

  it("creates a mock mint once, with the coin's decimals and symbol", async () => {
    const s = await service();
    const spec = { key: basket.tokens[0]!.mint, symbol: "WIF", name: "dogwifhat (demo)", decimals: 6 };
    await Promise.all([s.demo.ensureMint(spec), s.demo.ensureMint(spec)]);
    await s.demo.ensureMint(spec);
    expect(s.sent).toHaveLength(1);
    const ixs = instructions(s.sent[0]!);
    expect(ixs[2]!.data[1]).toBe(6);
    expect(ixs[3]!.data.includes(Buffer.from("dogwifhat (demo)"))).toBe(true);
    // Signed by the treasury (fee payer) and the new mint.
    expect(s.sent[0]!.signatures.every((sig) => sig.some((b) => b !== 0))).toBe(true);
  });

  it("builds ONE treasury-signed transaction: user pays demo USDC, the treasury mints each coin at Jupiter's amount", async () => {
    const s = await service({ usdc: () => 1_000_000_000n });
    const r = await s.demo.buildBuy(basket, "2026-12-13T00:00:00Z", { userPublicKey: user.publicKey.toBase58(), categoryId: CATEGORY, amountUsd: 10 });
    expect(r.cluster).toBe("devnet");
    expect(r.legs.map((l) => l.coinId)).toEqual(basket.tokens.map((t) => t.coinId));

    const tx = VersionedTransaction.deserialize(Buffer.from(r.transaction, "base64"));
    expect(tx.version).toBe("legacy");
    expect(tx.serialize().length).toBeLessThanOrEqual(1232);
    expect(tx.message.recentBlockhash).toBe(BLOCKHASH);
    expect(r.lastValidBlockHeight).toBe(1234);
    // Treasury is fee payer (slot 0, signed); the user signs second (slot 1, empty).
    const signers = tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures).map((k) => k.toBase58());
    expect(signers).toEqual([s.demo.treasury.publicKey.toBase58(), user.publicKey.toBase58()]);
    expect(await s.demo.treasury.verifySignature(tx.signatures[0]!, tx.message.serialize())).toBe(true);
    expect(tx.signatures[1]!.every((b) => b === 0)).toBe(true);

    const ixs = instructions(tx);
    const usdcMint = (await s.demo.devnetMint("USDC")).toBase58();
    const transfer = ixs.find((i) => i.program === TOKEN_2022_PROGRAM.toBase58() && i.data[0] === 12)!;
    expect(transfer.accounts[1]).toBe(usdcMint);
    expect(transfer.accounts[3]).toBe(user.publicKey.toBase58());
    expect(transfer.data.readBigUInt64LE(1)).toBe(BigInt(r.input.amountRaw));
    expect(transfer.data[9]).toBe(6);
    expect(r.input.amount).toBeCloseTo(10, 4);

    const mints = ixs.filter((i) => i.program === TOKEN_2022_PROGRAM.toBase58() && i.data[0] === 7);
    expect(mints).toHaveLength(r.legs.length);
    for (const [i, leg] of r.legs.entries()) {
      // Amount: the (fake) Jupiter quote for this coin's share of the USDC.
      const usdcRaw = BigInt(Math.floor(10 * basket.tokens[i]!.weight * 1e6));
      expect(leg.amountOutRaw).toBe((usdcRaw * 1000n).toString());
      expect(leg.amountSource).toBe("jupiter");
      expect(mints[i]!.accounts[0]).toBe(leg.devnetMint);
      expect(mints[i]!.accounts[1]).toBe((await associatedTokenAddress(user.publicKey, new PublicKey(leg.devnetMint))).toBase58());
      expect(mints[i]!.accounts[2]).toBe(s.demo.treasury.publicKey.toBase58());
      expect(mints[i]!.data.readBigUInt64LE(1)).toBe(BigInt(leg.amountOutRaw));
    }
    // The user's token accounts are created by the treasury (payer = account 0).
    const atas = ixs.filter((i) => i.program === ATA_PROGRAM.toBase58());
    expect(atas.length).toBe(r.legs.length + 1);
    expect(atas.every((a) => a.accounts[0] === s.demo.treasury.publicKey.toBase58())).toBe(true);
    // Quotes are real mainnet USDC -> mainnet coin.
    expect(s.jup.calls.every((c) => c.startsWith(`${config.usdcMint}>`))).toBe(true);
  });

  it("falls back to the CoinGecko price when Jupiter can't quote a coin", async () => {
    const t = basket.tokens[0]!;
    const s = await service({ usdc: () => 1_000_000_000n }, [t.mint]);
    const r = await s.demo.buildBuy(basket, "x", { userPublicKey: user.publicKey.toBase58(), categoryId: CATEGORY, amountUsd: 10 });
    const leg = r.legs.find((l) => l.coinId === t.coinId)!;
    expect(leg.amountSource).toBe("price");
    expect(leg.amountOut).toBeCloseTo((10 * t.weight) / t.priceUsd, 0);
    expect(r.warnings.join(" ")).toMatch(/no Jupiter quote/);
  });

  it("422 when the wallet lacks demo USDC; 422 with logs when the simulation fails; 503 when the treasury is empty", async () => {
    const poor = await service({ usdc: () => 1_000_000n });
    await expect(poor.demo.buildBuy(basket, "x", { userPublicKey: user.publicKey.toBase58(), categoryId: CATEGORY, amountUsd: 10 })).rejects.toMatchObject({
      status: 422,
      details: { code: "insufficient_balance", needed: expect.closeTo(10, 4), available: 1 },
    });
    const sim = await service({ usdc: () => 1_000_000_000n, simErr: true });
    await expect(sim.demo.buildBuy(basket, "x", { userPublicKey: user.publicKey.toBase58(), categoryId: CATEGORY, amountUsd: 10 })).rejects.toMatchObject({
      status: 422,
      details: { code: "simulation_failed" },
    });
    const broke = await service({ lamports: 1000n });
    await expect(broke.demo.faucet(user.publicKey.toBase58())).rejects.toBeInstanceOf(DemoError);
    await expect(broke.demo.faucet(user.publicKey.toBase58())).rejects.toMatchObject({ status: 503 });
  });

  it("faucet: mints 10 demo USDC into the user's token account, treasury pays; refuses a well-funded wallet", async () => {
    const s = await service({ usdc: () => 0n });
    const r = await s.demo.faucet(user.publicKey.toBase58());
    expect(r.amount).toBe(10);
    const tx = s.sent.at(-1)!;
    expect(tx.message.header.numRequiredSignatures).toBe(1);
    const mint = instructions(tx).find((i) => i.data[0] === 7 && i.program === TOKEN_2022_PROGRAM.toBase58())!;
    expect(mint.data.readBigUInt64LE(1)).toBe(10_000_000n);
    expect(mint.accounts[1]).toBe((await associatedTokenAddress(user.publicKey, await s.demo.devnetMint("USDC"))).toBase58());

    const rich = await service({ usdc: () => 60_000_000n });
    await expect(rich.demo.faucet(user.publicKey.toBase58())).rejects.toMatchObject({ status: 422, details: { code: "faucet_balance_high" } });
  });

  it("portfolio: values the mock coins at the snapshot's mainnet prices", async () => {
    const s = await service();
    const t = basket.tokens[0]!;
    const devnet = (await s.demo.devnetMint(t.mint)).toBase58();
    const usdc = (await s.demo.devnetMint("USDC")).toBase58();
    s.chain.tokenAccounts = async () => [
      { mint: devnet, raw: 2_500_000n, decimals: 6 },
      { mint: usdc, raw: 3_000_000n, decimals: 6 },
      { mint: "So11111111111111111111111111111111111111112", raw: 1n, decimals: 9 },
    ];
    const p = await s.demo.portfolio(user.publicKey.toBase58(), [{ ...t, priceUsd: 2 }], () => [{ id: CATEGORY, name: "Meme" }]);
    expect(p.usdc).toBe(3);
    expect(p.holdings).toEqual([expect.objectContaining({ coinId: t.coinId, amount: 2.5, priceUsd: 2, valueUsd: 5, themes: [{ id: CATEGORY, name: "Meme" }] })]);
    expect(p.totalUsd).toBe(5);
  });
});

describe("demo routes", () => {
  const dir = mkdtempSync(join(tmpdir(), "nb-demo-"));
  let app: ReturnType<typeof createApp>;
  let snapshots: SnapshotService;
  let faucetUser: string;
  beforeAll(async () => {
    faucetUser = (await Keypair.fromSeed(createHash("sha256").update("faucet-user").digest())).publicKey.toBase58();
    const s = await service({ usdc: (owner) => (owner === faucetUser ? 0n : 1_000_000_000n) });
    snapshots = new SnapshotService(d, { file: join(dir, "s.json"), log: () => {} });
    app = createApp({ ...d, demo: s.demo }, snapshots);
  });
  const post = (path: string, body: unknown, ip = "1.1.1.1") =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

  it("501 when the demo is off", async () => {
    const off = createApp(d, new SnapshotService(d, { file: join(dir, "off.json"), log: () => {} }));
    expect((await off.request("/demo/info")).status).toBe(501);
    expect((await off.request("/demo/faucet", { method: "POST", body: "{}" })).status).toBe(501);
  });

  it("info names the treasury and the demo USDC mint", async () => {
    const r = (await (await app.request("/demo/info")).json()) as { cluster: string; treasury: string; usdcMint: string };
    expect(r.cluster).toBe("devnet");
    expect(r.treasury).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });

  it("build: 503 before the snapshot, 400/404 for bad input, 200 after", async () => {
    const body = { userPublicKey: user.publicKey.toBase58(), categoryId: CATEGORY, amountUsd: 10 };
    expect((await post("/demo/swap/build", body, "2.2.2.1")).status).toBe(503);
    await snapshots.refresh(Date.parse(d.fx.recordedAt));
    expect((await post("/demo/swap/build", { ...body, userPublicKey: "nope" }, "2.2.2.2")).status).toBe(400);
    expect((await post("/demo/swap/build", { ...body, amountUsd: 5000 }, "2.2.2.2")).status).toBe(400);
    expect((await post("/demo/swap/build", { ...body, categoryId: "dog-themed-coins" }, "2.2.2.2")).status).toBe(404);
    const res = await post("/demo/swap/build", body, "2.2.2.3");
    expect(res.status).toBe(200);
    const r = (await res.json()) as { transaction: string; legs: unknown[] };
    expect(r.legs.length).toBeGreaterThan(0);
    expect(typeof r.transaction).toBe("string");
  });

  it("faucet is rate-limited per wallet", async () => {
    const codes: number[] = [];
    for (let i = 0; i < config.demo.faucetPerWalletPerHour; i++) codes.push((await post("/demo/faucet", { userPublicKey: faucetUser }, `3.3.3.${i}`)).status);
    expect(codes).toEqual(Array(config.demo.faucetPerWalletPerHour).fill(200));
    const last = await post("/demo/faucet", { userPublicKey: faucetUser }, "3.3.3.99");
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("status and portfolio", async () => {
    const st = (await (await post("/demo/swap/status", { signatures: ["5".repeat(88)] })).json()) as { statuses: { state: string }[] };
    expect(st.statuses[0]!.state).toBe("confirmed");
    expect((await post("/demo/swap/status", { signatures: [] })).status).toBe(400);
    const p = await app.request(`/demo/portfolio/${user.publicKey.toBase58()}`);
    expect(p.status).toBe(200);
    expect((await app.request("/demo/portfolio/bad")).status).toBe(400);
  });
});
