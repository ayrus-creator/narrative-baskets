import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ComputeBudgetProgram, MessageV0, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { beforeAll, describe, expect, it } from "vitest";
import { IpRateLimit, createApp } from "../src/app.js";
import type { JupiterBuild, SignatureStatus, SimulationResult, SwapBuildParams, WalletChain } from "../src/clients/types.js";
import { config } from "../src/config.js";
import { type BasketResult, buildBasket } from "../src/engine/basket.js";
import { SnapshotService } from "../src/snapshot.js";
import { type SwapDeps, SwapRequestError, buildSwaps, computeUnitPrice, usesSharedAccounts, validateSwapRequest } from "../src/swap/build.js";
import { fixtureDeps } from "./fixtureSource.js";

/** A real response of GET https://api.jup.ag/swap/v2/build (USDC -> WIF, 1 USDC), recorded 2026-12-13. */
const FIXTURE: JupiterBuild = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "jupiter", "build-usdc-wif.json"), "utf8"));
/** Any valid address (nothing is signed in these tests). */
const USER = new PublicKey(createHash("sha256").update("test-user").digest()).toBase58();
const FIXTURE_TAKER = "CuHtFmN4WvZBRu4dAMoBNZ4i3uASwxMun85nUyy2Ka9Q";
const USDC = config.usdcMint;
const SOL = config.swap.solMint;
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const FRESH_BLOCKHASH = new PublicKey(createHash("sha256").update("fresh-blockhash").digest()).toBase58();

const d = fixtureDeps("solana-meme-coins");
const CATEGORY = "solana-meme-coins";
let basket: BasketResult;
beforeAll(async () => {
  basket = await buildBasket(d.src, d.jup, CATEGORY, d.fx.basketUsd, Date.parse(d.fx.recordedAt), d.rpc);
});

interface MockOpts {
  blockhashFails?: boolean;
  usdcRaw?: bigint;
  lamports?: bigint;
  /** Mints whose Jupiter build throws. */
  jupiterFails?: string[];
  /** Lookup tables reported missing on-chain. */
  missingTables?: (address: string, call: number) => boolean;
  /** Mints whose simulation fails. */
  simFails?: string[];
  units?: number;
  existing?: (address: string) => boolean;
  solPrice?: number;
  /** Jupiter returns a short route (fits without lookup tables) when maxAccounts is at most this. */
  shortRouteAt?: number;
  /** Mints whose route, unless maxAccounts is at most `locksOkAt`, fails with TooManyAccountLocks. */
  tooManyLocks?: string[];
  locksOkAt?: number;
}

function mockDeps(o: MockOpts = {}) {
  const calls: SwapBuildParams[] = [];
  const simulated: VersionedTransaction[] = [];
  const mintOfTx = new Map<string, string>();
  let existsCalls = 0;
  const deps: SwapDeps = {
    jupiter: {
      async build(p) {
        calls.push(p);
        if (o.jupiterFails?.includes(p.outputMint)) throw new Error("HTTP 400: NO_ROUTES_FOUND");
        // The fixture was built for FIXTURE_TAKER; Jupiter builds for the requested taker.
        const b: JupiterBuild = JSON.parse(JSON.stringify(FIXTURE).replaceAll(FIXTURE_TAKER, p.taker));
        b.inputMint = p.inputMint;
        b.outputMint = p.outputMint;
        b.inAmount = p.amountRaw.toString();
        if (o.tooManyLocks?.includes(p.outputMint) && !(p.maxAccounts && p.maxAccounts <= (o.locksOkAt ?? 40))) {
          b.swapInstruction = { ...b.swapInstruction, data: Buffer.concat([Buffer.from(b.swapInstruction.data, "base64"), Buffer.from("LOCKS")]).toString("base64") };
        }
        // A small maxAccounts gets a short route: far fewer accounts in the swap.
        if (p.maxAccounts && p.maxAccounts <= (o.shortRouteAt ?? 24)) {
          b.swapInstruction = { ...b.swapInstruction, accounts: b.swapInstruction.accounts.slice(0, 12) };
        }
        // Tag the swap's data so the simulator can tell legs apart.
        b.swapInstruction = { ...b.swapInstruction, data: Buffer.concat([Buffer.from(b.swapInstruction.data, "base64"), Buffer.from(p.outputMint)]).toString("base64") };
        // Make the created token account depend on the output mint.
        b.setupInstructions = b.setupInstructions.map((i) =>
          i.programId === ATA_PROGRAM ? { ...i, accounts: i.accounts.map((a, k) => (k === 1 ? { ...a, pubkey: ataOf(p.outputMint) } : k === 3 ? { ...a, pubkey: p.outputMint } : a)) } : i,
        );
        return b;
      },
    },
    chain: {
      async simulate(txBase64): Promise<SimulationResult> {
        const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
        simulated.push(tx);
        const data = Buffer.from(tx.message.compiledInstructions.at(-1)!.data).toString("latin1");
        if (data.includes("LOCKS")) return { err: "TooManyAccountLocks", unitsConsumed: 0, logs: [] };
        const failing = o.simFails?.find((m) => data.endsWith(m));
        if (failing) mintOfTx.set(txBase64, failing);
        return failing
          ? { err: { InstructionError: [3, { Custom: 6001 }] }, unitsConsumed: 50_000, logs: ["Program log: AnchorError occurred. Error Code: SlippageToleranceExceeded. Error Number: 6001."] }
          : { err: null, unitsConsumed: o.units ?? 120_000, logs: [] };
      },
      async balances() {
        return { lamports: o.lamports ?? 1_000_000_000n, tokenRaw: o.usdcRaw ?? 1_000_000_000n };
      },
      async exists(addrs) {
        existsCalls++;
        const tables = Object.keys(FIXTURE.addressesByLookupTableAddress)
        return addrs.map((a) => (tables.includes(a) ? !(o.missingTables?.(a, existsCalls) ?? false) : (o.existing?.(a) ?? false)));
      },
      async latestBlockhash() {
        if (o.blockhashFails) throw new Error("rpc down");
        return { blockhash: FRESH_BLOCKHASH, lastValidBlockHeight: 400_000_150 };
      },
      async signatureStatuses(sigs): Promise<SignatureStatus[]> {
        return sigs.map((signature, i) => ({ signature, confirmationStatus: i === 0 ? "confirmed" : i === 1 ? null : "processed", err: i === 2 ? { InstructionError: [3, { Custom: 1 }] } : null }));
      },
    } satisfies WalletChain,
    prices: { solPriceUsd: async () => o.solPrice ?? 125 },
  };
  return { deps, calls, simulated };
}

/** A stand-in token-account address per mint (only identity matters here). */
const ataOf = (mint: string) => new PublicKey(createHash("sha256").update(`ata:${mint}`).digest()).toBase58();

describe("POST /swap/build request validation", () => {
  const ok = { userPublicKey: USER, inputMint: USDC, amountUsd: 10, categoryId: CATEGORY };
  it("accepts USDC or SOL between $1 and $1,000", () => {
    expect(validateSwapRequest(ok)).toEqual(ok);
    expect(validateSwapRequest({ ...ok, inputMint: SOL, amountUsd: 1 }).amountUsd).toBe(1);
    expect(validateSwapRequest({ ...ok, amountUsd: 1000 }).amountUsd).toBe(1000);
    expect(validateSwapRequest({ ...ok, coinIds: ["wif", "wif", "bonk"] }).coinIds).toEqual(["wif", "bonk"]);
  });
  it.each([
    [{ ...ok, amountUsd: 0.99 }, /between \$1 and \$1000/],
    [{ ...ok, amountUsd: 1000.01 }, /between \$1 and \$1000/],
    [{ ...ok, amountUsd: "10" }, /between/],
    [{ ...ok, inputMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" }, /USDC .* or SOL/],
    [{ ...ok, userPublicKey: "not-a-key" }, /not a valid Solana address/],
    [{ ...ok, categoryId: "" }, /categoryId/],
    [null, /userPublicKey is required/],
    [{ ...ok, coinIds: [] }, /coinIds must be/],
    [{ ...ok, coinIds: "wif" }, /coinIds must be/],
    [{ ...ok, coinIds: [1] }, /coinIds must be/],
    [{ ...ok, simpleRoutes: "yes" }, /simpleRoutes must be/],
  ])("rejects %j", (body, msg) => {
    expect(() => validateSwapRequest(body)).toThrow(msg);
  });
});

describe("buildSwaps (mocked Jupiter /build and RPC)", () => {
  const req = (o: Partial<{ inputMint: string; amountUsd: number; coinIds: string[]; simpleRoutes: boolean }> = {}) => ({ userPublicKey: USER, inputMint: USDC, amountUsd: 50, categoryId: CATEGORY, ...o });

  it("builds one unsigned v0 transaction per basket token, sized by weight, slippage 1%", async () => {
    const m = mockDeps({ units: 120_000 });
    const r = await buildSwaps(m.deps, basket, "2026-12-13T00:00:00.000Z", req());
    expect(r.legs.map((l) => l.symbol)).toEqual(basket.tokens.map((t) => t.symbol));
    expect(r.transactions).toHaveLength(basket.tokens.length);
    expect(m.calls.every((c) => c.slippageBps === 100 && c.taker === USER && c.inputMint === USDC)).toBe(true);
    for (const [i, t] of basket.tokens.entries()) {
      expect(m.calls[i]!.outputMint).toBe(t.mint);
      expect(m.calls[i]!.amountRaw).toBe(BigInt(Math.floor(50 * t.weight * 1e6)));
    }
    expect(r.input).toMatchObject({ asset: "USDC", amountUsd: 50, priceUsd: 1 });
    expect(Number(r.input.amountRaw)).toBeLessThanOrEqual(50_000_000);
    expect(Number(r.input.amountRaw)).toBeGreaterThan(49_999_990);

    const leg = r.legs[0]!;
    expect(leg.status).toBe("ready");
    expect(leg.expectedOut).toBeGreaterThan(0);
    expect(leg.minimumOut! / leg.expectedOut!).toBeCloseTo(0.99, 2);
    expect(leg.route).toEqual(FIXTURE.routePlan.map((p) => p.swapInfo.label));
    expect(leg.priceImpact).toBeCloseTo(Number(FIXTURE.priceImpactPct), 10);

    const tx = VersionedTransaction.deserialize(Buffer.from(r.transactions[0]!, "base64"));
    expect(tx.version).toBe(0);
    expect(tx.message.staticAccountKeys[0]!.toBase58()).toBe(USER);
    expect(tx.signatures).toHaveLength(1);
    expect(tx.signatures[0]!.every((b) => b === 0)).toBe(true);
    // The freshest "confirmed" blockhash, fetched after every leg was built, not Jupiter's.
    expect(tx.message.recentBlockhash).toBe(FRESH_BLOCKHASH);
    expect(tx.message).toBeInstanceOf(MessageV0);
    expect((tx.message as MessageV0).addressTableLookups.length).toBeGreaterThan(0);
    expect(tx.serialize().length).toBeLessThanOrEqual(1232);
    // First instruction: compute-unit limit = 1.2 x simulated units.
    const first = tx.message.compiledInstructions[0]!;
    const cuIx = ComputeBudgetProgram.setComputeUnitLimit({ units: 144_000 });
    expect(tx.message.staticAccountKeys[first.programIdIndex]!.equals(cuIx.programId)).toBe(true);
    expect(Buffer.from(first.data)).toEqual(Buffer.from(cuIx.data));
    expect(leg.computeUnitLimit).toBe(144_000);
    // Priority fee = CU price (1000 micro-lamports in the fixture) x limit.
    expect(leg.priorityFeeLamports).toBe(144);
    // Simulation ran with the 1.4M ceiling.
    expect(Buffer.from(m.simulated[0]!.message.compiledInstructions[0]!.data)).toEqual(Buffer.from(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }).data));
    expect(r.lastValidBlockHeight).toBe(400_000_150);
  });

  it("uses Jupiter's shared accounts: the only account created is the output token's", async () => {
    expect(usesSharedAccounts(FIXTURE)).toBe(true);
    const atas = FIXTURE.setupInstructions.filter((i) => i.programId === ATA_PROGRAM);
    expect(atas.map((i) => i.accounts[3]!.pubkey)).toEqual([FIXTURE.outputMint]);
    const r = await buildSwaps(mockDeps().deps, basket, "t", req());
    expect(r.legs.every((l) => l.sharedAccounts)).toBe(true);
    expect(r.warnings.some((w) => /shared accounts/.test(w))).toBe(false);
    // A plain `route` instruction (sha256("global:route")[0..8]) is flagged.
    const plain = { ...FIXTURE, swapInstruction: { ...FIXTURE.swapInstruction, data: Buffer.from("e517cb977ae3ad2a", "hex").toString("base64") } };
    expect(usesSharedAccounts(plain)).toBe(false);
  });

  it("keeps Jupiter's blockhash if the fresh one can't be fetched", async () => {
    const r = await buildSwaps(mockDeps({ blockhashFails: true }).deps, basket, "t", req());
    const tx = VersionedTransaction.deserialize(Buffer.from(r.transactions[0]!, "base64"));
    expect(tx.message.recentBlockhash).toBe(new PublicKey(Uint8Array.from(FIXTURE.blockhashWithMetadata.blockhash)).toBase58());
    expect(r.lastValidBlockHeight).toBe(FIXTURE.blockhashWithMetadata.lastValidBlockHeight);
  });

  it("parses the compute-unit price from Jupiter's compute-budget instruction", () => {
    expect(computeUnitPrice(FIXTURE.computeBudgetInstructions)).toBe(1000);
  });

  it("converts SOL input with the SOL price", async () => {
    const m = mockDeps({ solPrice: 125 });
    const r = await buildSwaps(m.deps, basket, "t", req({ inputMint: SOL, amountUsd: 20 }));
    expect(r.input).toMatchObject({ asset: "SOL", priceUsd: 125 });
    expect(m.calls[0]!.amountRaw).toBe(BigInt(Math.floor(((20 * basket.tokens[0]!.weight) / 125) * 1e9)));
    expect(r.totals.solNeeded).toBeGreaterThan(r.input.amount);
  });

  it("counts rent only for token accounts that don't exist yet", async () => {
    const first = basket.tokens[0]!.mint;
    const m = mockDeps({ existing: (a) => a === ataOf(first) });
    const r = await buildSwaps(m.deps, basket, "t", req());
    expect(r.legs[0]!.createsTokenAccount).toBe(false);
    expect(r.legs[1]!.createsTokenAccount).toBe(true);
    expect(r.totals.accountRentSol).toBeCloseTo(((basket.tokens.length - 1) * 2_039_280) / 1e9, 9);
  });

  it("builds only the requested coins, each at its basket share of amountUsd", async () => {
    const m = mockDeps();
    const [, second, third] = basket.tokens;
    const r = await buildSwaps(m.deps, basket, "t", req({ coinIds: [third!.coinId, second!.coinId] }));
    expect(r.legs.map((l) => l.coinId)).toEqual([second!.coinId, third!.coinId]);
    expect(r.transactions).toHaveLength(2);
    expect(r.legs[0]!.usdIn).toBeCloseTo(50 * second!.weight, 2);
    expect(m.calls.map((c) => c.outputMint)).toEqual([second!.mint, third!.mint]);
  });

  it("simpleRoutes: legacy transactions without lookup tables, Jupiter asked for fewer accounts", async () => {
    const m = mockDeps({ shortRouteAt: 20 });
    const r = await buildSwaps(m.deps, basket, "t", req({ simpleRoutes: true, coinIds: [basket.tokens[0]!.coinId] }));
    expect(r.legs[0]!.status).toBe("ready");
    // 24 accounts still too big without tables; 20 fits.
    expect(m.calls.map((c) => c.maxAccounts)).toEqual([24, 20]);
    const tx = VersionedTransaction.deserialize(Buffer.from(r.transactions[0]!, "base64"));
    expect(tx.message.version).toBe("legacy");
    expect("addressTableLookups" in tx.message ? tx.message.addressTableLookups : []).toEqual([]);
    expect(tx.message.recentBlockhash).toBe(FRESH_BLOCKHASH);
    expect(tx.serialize().length).toBeLessThanOrEqual(1232);
  });

  it("simpleRoutes: a coin with no route small enough is left out, with the sizes tried", async () => {
    const m = mockDeps({ shortRouteAt: 0 });
    await expect(buildSwaps(m.deps, basket, "t", req({ simpleRoutes: true, coinIds: [basket.tokens[0]!.coinId] }))).rejects.toMatchObject({
      status: 422,
      details: { legs: [expect.objectContaining({ error: expect.stringMatching(/no route small enough without lookup tables \(maxAccounts 24: \d+ bytes/) })] },
    });
  });

  it("without simpleRoutes, swaps stay v0 with lookup tables and Jupiter's default account limit", async () => {
    const m = mockDeps();
    const r = await buildSwaps(m.deps, basket, "t", req({ coinIds: [basket.tokens[0]!.coinId] }));
    expect(m.calls[0]!.maxAccounts).toBeUndefined();
    expect(VersionedTransaction.deserialize(Buffer.from(r.transactions[0]!, "base64")).message.version).toBe(0);
  });

  it("retries with fewer accounts when Jupiter's route locks too many (TooManyAccountLocks)", async () => {
    const mint = basket.tokens[0]!.mint;
    const m = mockDeps({ tooManyLocks: [mint], locksOkAt: 28 });
    const r = await buildSwaps(m.deps, basket, "t", req({ coinIds: [basket.tokens[0]!.coinId] }));
    expect(r.legs[0]!.status).toBe("ready");
    expect(m.calls.map((c) => c.maxAccounts)).toEqual([undefined, 40, 28]);
  });

  it("gives up with the simulation reason when even the smallest retry locks too many", async () => {
    const mint = basket.tokens[0]!.mint;
    const m = mockDeps({ tooManyLocks: [mint], locksOkAt: 10 });
    await expect(buildSwaps(m.deps, basket, "t", req({ coinIds: [basket.tokens[0]!.coinId] }))).rejects.toMatchObject({
      details: { legs: [expect.objectContaining({ error: "simulation failed: TooManyAccountLocks" })] },
    });
    expect(m.calls).toHaveLength(3);
  });

  it("refuses coinIds that are not in the basket", async () => {
    await expect(buildSwaps(mockDeps().deps, basket, "t", req({ coinIds: ["not-a-coin"] }))).rejects.toMatchObject({ status: 400 });
  });

  it("rejects before calling Jupiter when the wallet lacks the input amount", async () => {
    const m = mockDeps({ usdcRaw: 49_000_000n });
    await expect(buildSwaps(m.deps, basket, "t", req())).rejects.toMatchObject({ status: 422, details: { code: "insufficient_balance", asset: "USDC", available: 49 } });
    expect(m.calls).toHaveLength(0);
  });

  it("rejects when the wallet can't pay fees and new token accounts", async () => {
    const m = mockDeps({ lamports: 1_000_000n });
    await expect(buildSwaps(m.deps, basket, "t", req())).rejects.toMatchObject({ status: 422, details: { code: "insufficient_sol" } });
  });

  it("marks legs that fail to build or simulate, and leaves them out of the transactions", async () => {
    const [a, b] = basket.tokens;
    const m = mockDeps({ jupiterFails: [a!.mint], simFails: [b!.mint] });
    const r = await buildSwaps(m.deps, basket, "t", req());
    expect(r.legs[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/^Jupiter could not build this swap: .*NO_ROUTES_FOUND/) });
    expect(r.legs[0]!.transaction).toBeUndefined();
    expect(r.legs[1]).toMatchObject({ status: "failed", error: expect.stringMatching(/^simulation failed: .*SlippageToleranceExceeded/) });
    expect(r.transactions).toHaveLength(basket.tokens.length - 2);
    expect(r.totals).toMatchObject({ readyLegs: basket.tokens.length - 2, failedLegs: 2 });
    expect(r.warnings[0]).toMatch(new RegExp(`^2 of ${basket.tokens.length} coins could not be prepared \\(${a!.symbol}, ${b!.symbol}\\)`));
  });

  it("drops a lookup table missing on-chain when the transaction still fits", async () => {
    // The fixture's first table holds none of the swap's accounts that other tables lack, so it fits without it.
    const table = Object.keys(FIXTURE.addressesByLookupTableAddress)[0]!;
    const m = mockDeps({ missingTables: (a) => a === table });
    const r = await buildSwaps(m.deps, basket, "t", req());
    expect(r.legs.every((l) => l.status === "ready")).toBe(true);
    expect(m.calls).toHaveLength(basket.tokens.length);
    for (const t of r.transactions) {
      const tx = VersionedTransaction.deserialize(Buffer.from(t, "base64"));
      expect((tx.message as MessageV0).addressTableLookups.map((l) => l.accountKey.toBase58())).not.toContain(table);
      expect(tx.serialize().length).toBeLessThanOrEqual(1232);
    }
  });

  it("rebuilds without the DEX whose pool sits in a missing table when dropping it doesn't fit, then gives up", async () => {
    // Make every table "missing": the transaction can't fit without them, so the builder must route around.
    const all = Object.keys(FIXTURE.addressesByLookupTableAddress);
    const m = mockDeps({ missingTables: (a) => all.includes(a) });
    await expect(buildSwaps(m.deps, basket, "t", req())).rejects.toMatchObject({
      status: 422,
      details: { legs: expect.arrayContaining([expect.objectContaining({ error: expect.stringMatching(/lookup table that no longer exists on-chain .*3 tries, excluding /) })]) },
    });
    expect(m.calls).toHaveLength(basket.tokens.length * 3);
    // From the second build on, the DEXes of pools in the missing tables are excluded.
    const inTables = new Set(all.flatMap((k) => FIXTURE.addressesByLookupTableAddress[k]!));
    const labels = FIXTURE.routePlan.filter((r) => inTables.has(r.swapInfo.ammKey)).map((r) => r.swapInfo.label);
    expect(labels.length).toBeGreaterThan(0);
    expect(m.calls[0]!.excludeDexes).toBeUndefined();
    expect(new Set(m.calls[1]!.excludeDexes)).toEqual(new Set(labels));
  });

  it("rejects when no swap can be prepared", async () => {
    const m = mockDeps({ jupiterFails: basket.tokens.map((t) => t.mint) });
    await expect(buildSwaps(m.deps, basket, "t", req())).rejects.toMatchObject({ status: 422, details: { code: "no_ready_swaps" } });
  });

  it("refuses a theme without a basket", async () => {
    const m = mockDeps();
    await expect(buildSwaps(m.deps, { ...basket, status: "insufficient", tokens: [] }, "t", req())).rejects.toBeInstanceOf(SwapRequestError);
  });
});

describe("swap routes", () => {
  const dir = mkdtempSync(join(tmpdir(), "nb-swap-"));
  const m = mockDeps();
  const snapshots = new SnapshotService(d, { file: join(dir, "s.json"), log: () => {} });
  const app = createApp({ ...d, swap: m.deps }, snapshots);
  const post = (path: string, body: unknown, ip = "1.1.1.1") =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` }, body: JSON.stringify(body) });
  const body = { userPublicKey: USER, inputMint: USDC, amountUsd: 10, categoryId: CATEGORY };

  it("503 before the first snapshot, then builds from it", async () => {
    expect((await post("/swap/build", body, "9.9.9.1")).status).toBe(503);
    await snapshots.refresh(Date.parse(d.fx.recordedAt));
    const res = await post("/swap/build", body, "9.9.9.2");
    expect(res.status).toBe(200);
    const r = (await res.json()) as { transactions: string[]; legs: { symbol: string; status: string }[]; snapshotUpdatedAt: string };
    expect(r.transactions.length).toBe(r.legs.length);
    expect(r.snapshotUpdatedAt).toBe(snapshots.current!.updatedAt);
  });

  it("400 for a bad body, 404 for a theme not in the snapshot", async () => {
    expect((await post("/swap/build", { ...body, amountUsd: 0.5 }, "9.9.9.3")).status).toBe(400);
    const res = await post("/swap/build", { ...body, categoryId: "dog-themed-coins" }, "9.9.9.3");
    expect(res.status).toBe(404);
  });

  it("limits builds per client IP", async () => {
    const codes: number[] = [];
    for (let i = 0; i < config.swap.buildsPerIpPerMinute + 1; i++) codes.push((await post("/swap/build", { ...body, amountUsd: 0.5 }, "8.8.8.8")).status);
    expect(codes.at(-1)).toBe(429);
    expect(codes.slice(0, -1).every((c) => c === 400)).toBe(true);
    const w = new IpRateLimit(1, 60_000);
    expect(w.take("a", 0)).toBe(0);
    expect(w.take("a", 1_000)).toBe(59);
    expect(w.take("a", 60_000)).toBe(0);
  });

  it("POST /swap/status maps signature statuses", async () => {
    const sig = (c: string) => c.repeat(88);
    const res = await post("/swap/status", { signatures: [sig("2"), sig("3"), sig("4")] });
    expect(res.status).toBe(200);
    const r = (await res.json()) as { statuses: { state: string }[] };
    expect(r.statuses.map((s) => s.state)).toEqual(["confirmed", "not_found", "failed"]);
    expect((await post("/swap/status", { signatures: ["nope"] })).status).toBe(400);
    expect((await post("/swap/status", { signatures: Array(21).fill(sig("2")) })).status).toBe(400);
  });

  it("serves the icon named in the app's wallet identity", async () => {
    const res = await app.request("/icon.png");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer()).subarray(1, 4)).toEqual(new TextEncoder().encode("PNG"));
  });

  it("allows POST from other origins (CORS preflight)", async () => {
    const res = await app.request("/swap/build", { method: "OPTIONS", headers: { Origin: "https://x.app", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
    expect(res.headers.get("access-control-allow-methods")).toMatch(/POST/);
  });
});
