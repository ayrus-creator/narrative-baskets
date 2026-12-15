import {
  AddressLookupTableAccount,
  type Blockhash,
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { config } from "../config.js";
import type { JupiterBuild, JupiterInstruction, PriceSource, SwapBuildParams, SwapBuildSource, WalletChain } from "../clients/types.js";
import type { BasketResult } from "../engine/basket.js";

const C = config.swap;
/** Associated Token Account program; Jupiter's setup instructions create the user's token accounts with it. */
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
/** An address lookup table that is never deactivated (u64::MAX). */
const ACTIVE = 18_446_744_073_709_551_615n;

export type InputAsset = "USDC" | "SOL";

export interface SwapBuildRequest {
  userPublicKey: string;
  inputMint: string;
  /** The whole basket's size; each coin's share is amountUsd x its weight, with or without coinIds. */
  amountUsd: number;
  categoryId: string;
  /** Build only these coins of the basket (one wallet request per coin on slow phones, or a retry). */
  coinIds?: string[];
  /** Simple routes, WITHOUT address lookup tables (for diagnosing wallets that hang on them). */
  simpleRoutes?: boolean;
}

export interface SwapLeg {
  coinId: string;
  symbol: string;
  mint: string;
  weight: number;
  usdIn: number;
  /** Input amount in base units of the input asset. */
  inAmountRaw: string;
  /** Input amount in whole units (USDC or SOL). */
  inAmount: number;
  /** Expected tokens out (whole units) and the minimum after 1% slippage. */
  expectedOut: number | null;
  minimumOut: number | null;
  /** Jupiter's price impact, as a fraction (0.01 = 1%). */
  priceImpact: number | null;
  route: string[];
  status: "ready" | "failed";
  error?: string;
  /** Unsigned v0 transaction, base64; present when status is ready. */
  transaction?: string;
  lastValidBlockHeight?: number;
  computeUnitLimit?: number;
  priorityFeeLamports?: number;
  /** A token account for this coin will be created (rent is paid by the user). */
  createsTokenAccount?: boolean;
  /** The swap routes through Jupiter's shared accounts (no intermediate token accounts for the user). */
  sharedAccounts?: boolean;
}

export interface SwapBuildResult {
  categoryId: string;
  snapshotUpdatedAt: string;
  builtAt: string;
  userPublicKey: string;
  input: { asset: InputAsset; mint: string; amountUsd: number; amount: number; amountRaw: string; priceUsd: number };
  slippageBps: number;
  legs: SwapLeg[];
  /** Unsigned transactions of the ready legs, in leg order: sign and send them together. */
  transactions: string[];
  totals: {
    readyLegs: number;
    failedLegs: number;
    usdIn: number;
    networkFeeSol: number;
    /** Rent for new token accounts (and a temporary wrapped-SOL account, refunded on close). */
    accountRentSol: number;
    /** SOL the wallet needs on top of the input amount (fees + rent); includes the input when paying in SOL. */
    solNeeded: number;
  };
  balances: { sol: number; input: number };
  /** Transactions expire around this block height (150 blocks: ~31 s on mainnet's ~213 ms slots, Dec 2026). */
  lastValidBlockHeight: number | null;
  warnings: string[];
}

export class SwapRequestError extends Error {
  constructor(
    readonly status: 400 | 404 | 422,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface SwapDeps {
  jupiter: SwapBuildSource;
  chain: WalletChain;
  prices: PriceSource;
}

export function inputAsset(mint: string): InputAsset | null {
  return mint === config.usdcMint ? "USDC" : mint === C.solMint ? "SOL" : null;
}

const decimalsOf = (a: InputAsset) => (a === "USDC" ? 6 : 9);

/** Validate the request body; throws SwapRequestError(400). */
export function validateSwapRequest(body: unknown): SwapBuildRequest {
  const b = (body ?? {}) as Partial<Record<keyof SwapBuildRequest, unknown>>;
  if (typeof b.userPublicKey !== "string") throw new SwapRequestError(400, "userPublicKey is required");
  try {
    new PublicKey(b.userPublicKey);
  } catch {
    throw new SwapRequestError(400, "userPublicKey is not a valid Solana address");
  }
  if (typeof b.inputMint !== "string" || !inputAsset(b.inputMint)) {
    throw new SwapRequestError(400, `inputMint must be USDC (${config.usdcMint}) or SOL (${C.solMint})`);
  }
  const amountUsd = typeof b.amountUsd === "number" ? b.amountUsd : Number.NaN;
  if (!Number.isFinite(amountUsd) || amountUsd < C.minAmountUsd || amountUsd > C.maxAmountUsd) {
    throw new SwapRequestError(400, `amountUsd must be between $${C.minAmountUsd} and $${C.maxAmountUsd}`);
  }
  if (typeof b.categoryId !== "string" || !b.categoryId) throw new SwapRequestError(400, "categoryId is required");
  let coinIds: string[] | undefined;
  if (b.coinIds !== undefined) {
    if (!Array.isArray(b.coinIds) || b.coinIds.length === 0 || b.coinIds.length > 20 || !b.coinIds.every((c) => typeof c === "string" && c)) {
      throw new SwapRequestError(400, "coinIds must be a list of 1 to 20 coin ids");
    }
    coinIds = [...new Set(b.coinIds as string[])];
  }
  if (b.simpleRoutes !== undefined && typeof b.simpleRoutes !== "boolean") throw new SwapRequestError(400, "simpleRoutes must be true or false");
  return {
    userPublicKey: b.userPublicKey,
    inputMint: b.inputMint,
    amountUsd,
    categoryId: b.categoryId,
    ...(coinIds ? { coinIds } : {}),
    ...(b.simpleRoutes ? { simpleRoutes: true } : {}),
  };
}

const toIx = (i: JupiterInstruction) =>
  new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: i.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(i.data, "base64"),
  });

/** micro-lamports per CU from a ComputeBudget SetComputeUnitPrice instruction (tag 3, u64 LE). */
export function computeUnitPrice(ixs: JupiterInstruction[]): number {
  for (const i of ixs) {
    if (i.programId !== COMPUTE_BUDGET_PROGRAM) continue;
    const d = Buffer.from(i.data, "base64");
    if (d[0] === 3 && d.length >= 9) return Number(d.readBigUInt64LE(1));
  }
  return 0;
}

/**
 * Compile Jupiter's instructions into an unsigned v0 transaction for `payer`, with a compute-unit
 * limit (Jupiter's /build returns the price but not the limit). The tip instruction is left out:
 * it is only for Jupiter's /submit. `legacy`: a legacy message instead (no lookup tables allowed).
 */
export function compileSwap(b: JupiterBuild, payer: string, computeUnitLimit: number, blockhash?: string, legacy = false): VersionedTransaction {
  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnitLimit }),
    ...b.computeBudgetInstructions.map(toIx),
    ...b.setupInstructions.map(toIx),
    toIx(b.swapInstruction),
    ...(b.cleanupInstruction ? [toIx(b.cleanupInstruction)] : []),
    ...b.otherInstructions.map(toIx),
  ];
  const lookupTables = Object.entries(b.addressesByLookupTableAddress ?? {}).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: { deactivationSlot: ACTIVE, lastExtendedSlot: 0n, lastExtendedSlotStartIndex: 0, addresses: addresses.map((a) => new PublicKey(a)) },
      }),
  );
  // The blockhash comes as 32 raw bytes; base58 them (PublicKey does the same encoding).
  const recentBlockhash = (blockhash ?? new PublicKey(Uint8Array.from(b.blockhashWithMetadata.blockhash)).toBase58()) as string as Blockhash;
  const tm = new TransactionMessage({ payerKey: new PublicKey(payer), recentBlockhash, instructions });
  if (legacy) {
    if (lookupTables.length) throw new Error("a legacy transaction can't use lookup tables");
    return new VersionedTransaction(tm.compileToLegacyMessage());
  }
  return new VersionedTransaction(tm.compileToV0Message(lookupTables));
}

const b64 = (tx: VersionedTransaction) => Buffer.from(tx.serialize()).toString("base64");

/** Token accounts Jupiter's setup instructions create (ATA CreateIdempotent accounts: [payer, ata, owner, mint, ...]). */
const createdTokenAccounts = (b: JupiterBuild) =>
  b.setupInstructions.filter((i) => i.programId === ATA_PROGRAM && i.accounts.length >= 4).map((i) => ({ address: i.accounts[1]!.pubkey, mint: i.accounts[3]!.pubkey }));

/**
 * Anchor discriminators (sha256("global:<name>")[0..8]) of the Jupiter v6 swap instructions that route
 * through Jupiter's shared program accounts: no intermediate token accounts are created for the user on
 * multi-hop routes, so the only rent is for the output token's own account. Jupiter's /swap/v2/build
 * has no useSharedAccounts parameter; it picks shared_accounts_route_v2 itself (seen on every live route).
 */
const SHARED_ACCOUNTS_ROUTES = new Set(["c1209b3341d69c81" /* shared_accounts_route */, "d19853937cfed8e9" /* shared_accounts_route_v2 */]);

/** Whether the swap instruction uses shared accounts (see SHARED_ACCOUNTS_ROUTES). */
export const usesSharedAccounts = (b: JupiterBuild) => SHARED_ACCOUNTS_ROUTES.has(Buffer.from(b.swapInstruction.data, "base64").subarray(0, 8).toString("hex"));

/** A simulation failure that a route with fewer accounts avoids. */
const tooManyAccounts = (reason: string) => /TooManyAccountLocks|too many account/i.test(reason);

const errText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e));

/** Short reason from a failed simulation: the program's error log line if there is one. */
function simulationReason(err: unknown, logs: string[]): string {
  const line = [...logs].reverse().find((l) => /Error|failed|insufficient/i.test(l));
  return `simulation failed: ${line ? line.replace(/^Program log: /, "") : errText(err)}`;
}

class MissingTablesError extends Error {}

/** Solana's packet limit for a serialized transaction. */
export const MAX_TX_BYTES = 1232;

/**
 * Jupiter's /build sometimes references an address lookup table that no longer exists on-chain
 * (seen live: a closed table holding a Whirlpool pool, served on every WIF route at ~$1), so the
 * transaction can't load. Check every table exists. If one is missing:
 *  1. drop it (its accounts become static keys) if the transaction still fits in 1232 bytes;
 *  2. otherwise rebuild without the DEXes whose pools (routePlan ammKey) sit in the missing table,
 *     via /build's documented `excludeDexes`;
 * up to `swap.buildAttempts` builds.
 */
async function buildWithLiveTables(deps: SwapDeps, p: SwapBuildParams): Promise<JupiterBuild> {
  const excluded = new Set<string>(p.excludeDexes ?? []);
  let missing: string[] = [];
  for (let attempt = 0; attempt < C.buildAttempts; attempt++) {
    const b = await deps.jupiter.build({ ...p, ...(excluded.size ? { excludeDexes: [...excluded] } : {}) });
    const tables = Object.keys(b.addressesByLookupTableAddress ?? {});
    const exists = tables.length ? await deps.chain.exists(tables) : [];
    missing = tables.filter((_, i) => !exists[i]);
    if (missing.length === 0) return b;

    const pruned: JupiterBuild = {
      ...b,
      addressesByLookupTableAddress: Object.fromEntries(Object.entries(b.addressesByLookupTableAddress).filter(([k]) => !missing.includes(k))),
    };
    if (compileSwap(pruned, p.taker, C.maxComputeUnits).serialize().length <= MAX_TX_BYTES) return pruned;

    const inMissing = new Set(missing.flatMap((m) => b.addressesByLookupTableAddress[m] ?? []));
    for (const step of b.routePlan) if (inMissing.has(step.swapInfo.ammKey)) excluded.add(step.swapInfo.label);
  }
  throw new MissingTablesError(
    `Jupiter's routes used a lookup table that no longer exists on-chain (${missing.join(", ")}), ${C.buildAttempts} tries` +
      (excluded.size ? `, excluding ${[...excluded].join(", ")}` : ""),
  );
}

/**
 * A route that fits in one transaction WITHOUT address lookup tables: ask Jupiter for routes with fewer
 * and fewer accounts (`simpleRouteMaxAccounts`) until the compiled transaction, tables dropped, fits.
 */
async function buildWithoutTables(deps: SwapDeps, p: SwapBuildParams): Promise<JupiterBuild> {
  const sizes: string[] = [];
  for (const maxAccounts of C.simpleRouteMaxAccounts) {
    let b: JupiterBuild;
    try {
      b = { ...(await deps.jupiter.build({ ...p, maxAccounts })), addressesByLookupTableAddress: {} };
    } catch (e) {
      sizes.push(`maxAccounts ${maxAccounts}: ${errText(e).slice(0, 80)}`);
      continue;
    }
    const size = compileSwap(b, p.taker, C.maxComputeUnits, undefined, true).serialize().length;
    if (size <= MAX_TX_BYTES) return b;
    sizes.push(`maxAccounts ${maxAccounts}: ${size} bytes`);
  }
  throw new MissingTablesError(`no route small enough without lookup tables (${sizes.join("; ")})`);
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Build one unsigned swap transaction per basket token (snapshot weights), for the user's wallet to
 * sign and send. Each is simulated to size its compute-unit limit and catch failures before signing.
 */
export async function buildSwaps(deps: SwapDeps, basket: BasketResult, snapshotUpdatedAt: string, req: SwapBuildRequest, now = Date.now()): Promise<SwapBuildResult> {
  if (basket.status !== "ok" || basket.tokens.length === 0) {
    throw new SwapRequestError(404, `${req.categoryId} has no orbit you can launch into right now`);
  }
  const asset = inputAsset(req.inputMint)!;
  const dec = decimalsOf(asset);
  const priceUsd = asset === "USDC" ? 1 : await deps.prices.solPriceUsd();

  const tokens = req.coinIds ? basket.tokens.filter((t) => req.coinIds!.includes(t.coinId)) : basket.tokens;
  if (req.coinIds) {
    const unknown = req.coinIds.filter((id) => !basket.tokens.some((t) => t.coinId === id));
    if (unknown.length) throw new SwapRequestError(400, `not in the ${req.categoryId} basket: ${unknown.join(", ")}`);
  }
  const legsIn = tokens.map((t) => {
    const usd = req.amountUsd * t.weight;
    const raw = BigInt(Math.floor((usd / priceUsd) * 10 ** dec));
    return { t, usd, raw };
  });
  const totalRaw = legsIn.reduce((s, l) => s + l.raw, 0n);

  // Cheap check first, before any Jupiter call.
  const bal = await deps.chain.balances(req.userPublicKey, req.inputMint);
  const have = asset === "USDC" ? bal.tokenRaw : bal.lamports;
  if (have < totalRaw) {
    throw new SwapRequestError(422, `Not enough ${asset}: this buy needs ${Number(totalRaw) / 10 ** dec} ${asset}, the wallet has ${Number(have) / 10 ** dec}`, {
      code: "insufficient_balance",
      asset,
      needed: Number(totalRaw) / 10 ** dec,
      available: Number(have) / 10 ** dec,
    });
  }

  const legs: SwapLeg[] = [];
  const builds: (JupiterBuild | null)[] = [];
  const newAccounts: { address: string; mint: string }[][] = [];
  for (const { t, usd, raw } of legsIn) {
    const leg: SwapLeg = {
      coinId: t.coinId,
      symbol: t.symbol,
      mint: t.mint,
      weight: t.weight,
      usdIn: round(usd, 2),
      inAmountRaw: raw.toString(),
      inAmount: Number(raw) / 10 ** dec,
      expectedOut: null,
      minimumOut: null,
      priceImpact: null,
      route: [],
      status: "failed",
    };
    legs.push(leg);
    builds.push(null);
    newAccounts.push([]);
    if (raw <= 0n) {
      leg.error = "amount too small for this coin's share";
      continue;
    }
    // Jupiter's best route sometimes locks more accounts than a transaction may (TooManyAccountLocks) or
    // doesn't fit: ask again for routes with fewer accounts (`fewerAccountsRetry`).
    const attempts: (number | undefined)[] = req.simpleRoutes ? [undefined] : [undefined, ...C.fewerAccountsRetry];
    for (const [attempt, maxAccounts] of attempts.entries()) {
      const last = attempt === attempts.length - 1;
      leg.error = undefined;
      let b: JupiterBuild;
      try {
        const p = { inputMint: req.inputMint, outputMint: t.mint, amountRaw: raw, taker: req.userPublicKey, slippageBps: C.slippageBps, ...(maxAccounts ? { maxAccounts } : {}) };
        b = req.simpleRoutes ? await buildWithoutTables(deps, p) : await buildWithLiveTables(deps, p);
      } catch (e) {
        leg.error = e instanceof MissingTablesError ? e.message : `Jupiter could not build this swap: ${errText(e).slice(0, 200)}`;
        break;
      }
      const outDec = t.metrics.decimals ?? null;
      leg.expectedOut = outDec != null ? Number(b.outAmount) / 10 ** outDec : null;
      leg.minimumOut = outDec != null ? Number(b.otherAmountThreshold) / 10 ** outDec : null;
      leg.priceImpact = b.priceImpactPct != null ? Number(b.priceImpactPct) : null;
      leg.route = b.routePlan.map((r) => r.swapInfo.label);
      leg.sharedAccounts = usesSharedAccounts(b);
      leg.lastValidBlockHeight = b.blockhashWithMetadata.lastValidBlockHeight;
      newAccounts[newAccounts.length - 1] = createdTokenAccounts(b);
      builds[builds.length - 1] = b;

      try {
        const legacy = !!req.simpleRoutes;
        const sim = await deps.chain.simulate(b64(compileSwap(b, req.userPublicKey, C.maxComputeUnits, undefined, legacy)));
        if (sim.err) {
          leg.error = simulationReason(sim.err, sim.logs);
          if (!last && tooManyAccounts(leg.error)) continue;
          break;
        }
        const units = Math.min(C.maxComputeUnits, Math.ceil((sim.unitsConsumed ?? C.maxComputeUnits) * C.computeUnitMargin));
        const tx = compileSwap(b, req.userPublicKey, units, undefined, legacy);
        const size = tx.serialize().length;
        if (size > MAX_TX_BYTES) {
          leg.error = `transaction too large (${size} > ${MAX_TX_BYTES} bytes)`;
          if (!last) continue;
          break;
        }
        leg.transaction = b64(tx);
        leg.computeUnitLimit = units;
        leg.priorityFeeLamports = Math.ceil((computeUnitPrice(b.computeBudgetInstructions) * units) / 1e6);
        leg.status = "ready";
        break;
      } catch (e) {
        leg.error = `could not prepare the transaction: ${errText(e).slice(0, 200)}`;
        break;
      }
    }
    if (leg.status !== "ready") newAccounts[newAccounts.length - 1] = [];
  }

  // The freshest blockhash, fetched once after every leg is built and simulated (Jupiter's own blockhash is
  // as old as the leg's /build call, and the legs are built one after another under Jupiter's rate limit).
  // Every transaction then expires at the same block height, as late as possible.
  if (legs.some((l) => l.status === "ready")) {
    try {
      const fresh = await deps.chain.latestBlockhash();
      legs.forEach((l, i) => {
        if (l.status !== "ready") return;
        l.transaction = b64(compileSwap(builds[i]!, req.userPublicKey, l.computeUnitLimit!, fresh.blockhash, !!req.simpleRoutes));
        l.lastValidBlockHeight = fresh.lastValidBlockHeight;
      });
    } catch {
      // Keep Jupiter's blockhashes: still valid, just older.
    }
  }

  // Rent for token accounts that don't exist yet (a wrapped-SOL account is closed again by the swap's cleanup).
  const wanted = [...new Set(newAccounts.flat().map((a) => a.address))];
  const exists = wanted.length ? await deps.chain.exists(wanted) : [];
  const missing = new Set(wanted.filter((_, i) => !exists[i]));
  legs.forEach((l, i) => {
    if (l.status === "ready") l.createsTokenAccount = newAccounts[i]!.some((a) => a.mint === l.mint && missing.has(a.address));
  });
  const ready = legs.filter((l) => l.status === "ready");
  const rentAccounts = new Set(ready.flatMap((l) => newAccounts[legs.indexOf(l)]!.filter((a) => missing.has(a.address)).map((a) => a.address)));
  const rentLamports = rentAccounts.size * C.tokenAccountRentLamports;
  const feeLamports = ready.reduce((s, l) => s + C.baseFeeLamportsPerSignature + (l.priorityFeeLamports ?? 0), 0);
  const inputLamports = asset === "SOL" ? ready.reduce((s, l) => s + BigInt(l.inAmountRaw), 0n) : 0n;
  const solNeeded = Number(inputLamports + BigInt(rentLamports + feeLamports)) / 1e9;

  const warnings: string[] = [];
  const failed = legs.filter((l) => l.status === "failed");
  if (ready.length === 0) {
    throw new SwapRequestError(422, "None of the swaps could be prepared", { code: "no_ready_swaps", legs });
  }
  if (failed.length) {
    warnings.push(`${failed.length} of ${legs.length} coins could not be prepared (${failed.map((l) => l.symbol).join(", ")}); you would buy only the others, so the orbit's weights would be off.`);
  }
  const unshared = ready.filter((l) => l.sharedAccounts === false);
  if (unshared.length) {
    warnings.push(`${unshared.map((l) => l.symbol).join(", ")}: Jupiter's route doesn't use shared accounts, so the swap may open extra temporary token accounts.`);
  }
  if (bal.lamports < BigInt(Math.ceil(solNeeded * 1e9))) {
    throw new SwapRequestError(422, `Not enough SOL for network fees and new token accounts: needs about ${round(solNeeded, 5)} SOL, the wallet has ${Number(bal.lamports) / 1e9}`, {
      code: "insufficient_sol",
      needed: round(solNeeded, 6),
      available: Number(bal.lamports) / 1e9,
    });
  }

  const heights = ready.map((l) => l.lastValidBlockHeight!).filter((h) => h > 0);
  return {
    categoryId: req.categoryId,
    snapshotUpdatedAt,
    builtAt: new Date(now).toISOString(),
    userPublicKey: req.userPublicKey,
    input: { asset, mint: req.inputMint, amountUsd: req.amountUsd, amount: Number(totalRaw) / 10 ** dec, amountRaw: totalRaw.toString(), priceUsd },
    slippageBps: C.slippageBps,
    legs,
    transactions: ready.map((l) => l.transaction!),
    totals: {
      readyLegs: ready.length,
      failedLegs: failed.length,
      usdIn: round(ready.reduce((s, l) => s + l.usdIn, 0), 2),
      networkFeeSol: feeLamports / 1e9,
      accountRentSol: rentLamports / 1e9,
      solNeeded: round(solNeeded, 9),
    },
    balances: { sol: Number(bal.lamports) / 1e9, input: Number(have) / 10 ** dec },
    lastValidBlockHeight: heights.length ? Math.min(...heights) : null,
    warnings,
  };
}
