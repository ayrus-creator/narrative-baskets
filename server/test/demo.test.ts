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
import { IdentityService } from "../src/identity/seeker.js";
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

  it("faucet: a Seeker Genesis Token holder gets the Seeker amount", async () => {
    const seekerUser = (await Keypair.fromSeed(createHash("sha256").update("seeker-user").digest())).publicKey.toBase58();
    const s = await service({ usdc: () => 0n });
    const identity = new IdentityService(
      { sgtMints: async (o) => (o === seekerUser ? ["SGTmint1111111111111111111111111111111111111"] : []), primarySkr: async () => null, allSkr: async () => [] },
      60_000,
      () => {},
    );
    const seekerApp = createApp({ ...d, demo: s.demo, identity }, snapshots);
    const r = (await (
      await seekerApp.request("/demo/faucet", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "8.8.8.8" }, body: JSON.stringify({ userPublicKey: seekerUser }) })
    ).json()) as { amount: number; seeker: boolean };
    expect(r).toMatchObject({ amount: config.demo.seekerFaucetUsdc, seeker: true });
    const other = (await (
      await seekerApp.request("/demo/faucet", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "8.8.8.9" }, body: JSON.stringify({ userPublicKey: faucetUser }) })
    ).json()) as { amount: number; seeker: boolean };
    expect(other).toMatchObject({ amount: config.demo.faucetUsdc, seeker: false });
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

describe("cash out", () => {
  it("builds ONE treasury-signed transaction: the user burns each coin, the treasury mints demo USDC at Jupiter's price", async () => {
    const s = await service();
    const t = basket.tokens[0]!;
    const devnet = (await s.demo.devnetMint(t.mint)).toBase58();
    s.chain.tokenAccounts = async () => [{ mint: devnet, raw: 2_500_000n, decimals: 6 }];
    const r = await s.demo.buildCashOut(
      { userPublicKey: user.publicKey.toBase58(), coins: [{ mainnetMint: t.mint, amountRaw: "3000000" }] },
      () => ({ symbol: t.symbol, name: t.name, priceUsd: 2 }),
    );
    // Capped at the 2.5 coins held; Jupiter's coin -> USDC quote prices it.
    expect(r.legs).toEqual([expect.objectContaining({ symbol: t.symbol, amount: 2.5, amountRaw: "2500000", usdSource: "jupiter", closesAccount: true })]);
    expect(s.jup.calls).toContain(`${t.mint}>${config.usdcMint}:2500000`);
    expect(r.usdcOutRaw).toBe((2_500_000n * 1000n).toString());
    expect(r.warnings.join(" ")).toMatch(/holds less/);

    const tx = VersionedTransaction.deserialize(Buffer.from(r.transaction, "base64"));
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(keys[0]).toBe(s.demo.treasury.publicKey.toBase58());
    expect(keys[1]).toBe(user.publicKey.toBase58());
    expect(tx.signatures[0]!.some((b) => b !== 0)).toBe(true);
    expect(tx.signatures[1]!.every((b) => b === 0)).toBe(true);
    const ixs = instructions(tx);
    expect(ixs.map((i) => (i.program === ATA_PROGRAM.toBase58() ? "ata" : i.data[0]))).toEqual([15, 9, "ata", 7]);
    expect(ixs[0]!.data.readBigUInt64LE(1)).toBe(2_500_000n);
    // The emptied account's rent goes back to the treasury.
    expect(ixs[1]!.accounts[1]).toBe(s.demo.treasury.publicKey.toBase58());
  });

  it("prices from CoinGecko when Jupiter can't quote; 422 when the wallet holds none of the coins", async () => {
    const s = await service({}, [config.usdcMint]);
    const t = basket.tokens[0]!;
    const devnet = (await s.demo.devnetMint(t.mint)).toBase58();
    s.chain.tokenAccounts = async () => [{ mint: devnet, raw: 1_000_000n, decimals: 6 }];
    const r = await s.demo.buildCashOut(
      { userPublicKey: user.publicKey.toBase58(), coins: [{ mainnetMint: t.mint, amountRaw: "500000" }] },
      () => ({ symbol: t.symbol, name: t.name, priceUsd: 2 }),
    );
    expect(r.legs[0]).toMatchObject({ usdSource: "price", usdOut: 1, closesAccount: false });
    s.chain.tokenAccounts = async () => [];
    await expect(
      s.demo.buildCashOut({ userPublicKey: user.publicKey.toBase58(), coins: [{ mainnetMint: t.mint, amountRaw: "1" }] }, () => null),
    ).rejects.toMatchObject({ status: 422, details: { code: "nothing_to_sell" } });
  });

  it("logs a refill warning when the treasury runs low, at most every 10 minutes", async () => {
    const logs: string[] = [];
    const f = fakeChain({ lamports: 200_000_000n });
    const demo = await DemoService.create(secret, f.chain, fakeJup(), d.rpc, (m) => logs.push(m));
    await demo.checkTreasury();
    await demo.checkTreasury();
    expect(logs.filter((l) => l.includes("WARNING"))).toHaveLength(1);
    expect(logs[0]).toMatch(/low on devnet SOL: 0.2 SOL.*faucet.solana.com/);
  });
});

describe("guardian and watchlist routes", () => {
  const dir = mkdtempSync(join(tmpdir(), "nb-guard-"));
  let app: ReturnType<typeof createApp>;
  let snapshots: SnapshotService;
  beforeAll(async () => {
    const s = await service({ usdc: () => 1_000_000_000n });
    snapshots = new SnapshotService(d, { file: join(dir, "s.json"), log: () => {} });
    await snapshots.refresh(Date.parse(d.fx.recordedAt));
    app = createApp({ ...d, demo: s.demo }, snapshots);
  });
  const post = (path: string, body: unknown, ip = "4.4.4.4") =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

  it("check: each held coin's status with plain reasons, each theme's trend", async () => {
    const snap = snapshots.current!;
    const b = snap.baskets[CATEGORY]!;
    const good = b.tokens[0]!;
    const bad = b.rejected.find((r) => r.stage === "safety" && r.checks.some((c) => c.status === "fail"))!;
    const res = await post("/demo/check", { categoryIds: [CATEGORY, "gone-theme"], mints: [good.mint, bad.mint, "unknownmint"] });
    expect(res.status).toBe(200);
    const r = (await res.json()) as {
      coins: Record<string, { status: string; priceUsd: number | null; failures: { short: string; plain: string }[] } | null>;
      themes: Record<string, { trend: string | null; buyable: boolean; note?: string }>;
    };
    expect(r.coins[good.mint]).toMatchObject({ status: "pass", failures: [] });
    expect(r.coins[bad.mint]!.status).toBe("fail");
    expect(r.coins[bad.mint]!.failures[0]!.short).toMatch(/\w/);
    expect(r.coins[bad.mint]!.failures[0]!.plain).toMatch(/\.$/);
    expect(r.coins.unknownmint).toBeNull();
    expect(["Rising", "Steady", "Fading"]).toContain(r.themes[CATEGORY]!.trend);
    expect(r.themes["gone-theme"]).toMatchObject({ trend: null, buyable: false });
    expect((await post("/demo/check", { categoryIds: "x", mints: [] })).status).toBe(400);
  });

  it("cash-out build validates its input", async () => {
    expect((await post("/demo/cashout/build", { userPublicKey: user.publicKey.toBase58(), coins: [] })).status).toBe(400);
    expect((await post("/demo/cashout/build", { userPublicKey: user.publicKey.toBase58(), coins: [{ mainnetMint: "x", amountRaw: "1" }] })).status).toBe(400);
    const t = basket.tokens[0]!;
    // The fake wallet holds no coins: nothing to sell.
    const r = await post("/demo/cashout/build", { userPublicKey: user.publicKey.toBase58(), coins: [{ mainnetMint: t.mint, amountRaw: "1" }] });
    expect(r.status).toBe(422);
  });

  it("watchlist detail: 404 off the list; /narratives leaves out per-coin data", async () => {
    expect((await app.request("/watchlist/not-a-theme")).status).toBe(404);
    const n = (await (await app.request("/narratives")).json()) as { watchlist: Record<string, unknown>[] };
    for (const w of n.watchlist) expect(w.coins).toBeUndefined();
  });

  it("watchlist detail: passing coins, the rest grouped by their first failed check, and the banner", async () => {
    const snap = snapshots.current!;
    const base = snap.narratives.narratives[0] ?? snap.narratives.noSafeBasket![0]!;
    const coin = (symbol: string, passed: boolean, check?: string) => ({
      coinId: symbol.toLowerCase(), symbol, name: symbol, mint: `${symbol}mint`, priceUsd: 1, passed,
      plain: [`${symbol} sentence.`],
      failures: check ? [{ check, short: "pool too small", plain: `${symbol} pool is small.` }] : [],
    });
    snap.narratives.watchlist.push({
      ...base, id: "cats", name: "Cats", flag: "watchlist", passingTokens: ["A", "B", "C"], needed: 4,
      coins: [coin("A", true), coin("B", true), coin("C", true), coin("D", false, "liquidity"), coin("E", false, "liquidity"), coin("F", false, "holders")],
    });
    const r = (await (await app.request("/watchlist/cats")).json()) as {
      banner: string; trend: string; passed: { symbol: string }[]; failedGroups: { check: string; title: string; coins: { symbol: string }[] }[];
    };
    expect(r.banner).toBe("Forming: 3 safe coins so far; an orbit needs 4. Not open for launch yet.");
    expect(r.passed.map((c) => c.symbol)).toEqual(["A", "B", "C"]);
    expect(r.failedGroups.map((g) => [g.check, g.coins.length])).toEqual([["liquidity", 2], ["holders", 1]]);
    expect(r.failedGroups[0]!.title).toBe("2 coins have trading pools that are too small.");
    snap.narratives.watchlist.pop();
  });
});
