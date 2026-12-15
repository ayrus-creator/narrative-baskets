import { createHmac } from "node:crypto";
import { Keypair, PublicKey, type TransactionInstruction, TransactionMessage, VersionedTransaction, type Blockhash } from "@solana/web3.js";
import type { MintAccountSource, QuoteSource, SignatureStatus, SimulationResult } from "../clients/types.js";
import { config } from "../config.js";
import type { BasketResult } from "../engine/basket.js";
import { sleep } from "../lib/rateLimiter.js";
import {
  MINT_WITH_POINTER_LEN,
  TOKEN_2022_PROGRAM,
  type TokenMetadata,
  associatedTokenAddress,
  burnChecked,
  closeAccount,
  createAtaIdempotent,
  createMintInstructions,
  metadataExtensionLen,
  mintTo,
  transferChecked,
} from "./spl.js";

const D = config.demo;

/** Devnet RPC calls the demo makes (SolanaRpcClient pointed at devnet implements them). */
export interface DemoChain {
  latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
  exists(addresses: string[]): Promise<boolean[]>;
  simulate(txBase64: string): Promise<SimulationResult>;
  sendTransaction(txBase64: string): Promise<string>;
  signatureStatuses(signatures: string[]): Promise<SignatureStatus[]>;
  minimumBalance(size: number): Promise<number>;
  lamports(owner: string): Promise<bigint>;
  tokenAccounts(owner: string, programId: string): Promise<{ mint: string; raw: bigint; decimals: number }[]>;
}

export class DemoError extends Error {
  constructor(
    readonly status: 400 | 404 | 422 | 429 | 503,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("not base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

/**
 * DEVNET_TREASURY_SECRET: the treasury's 64-byte secret key as a JSON array (solana-keygen's file
 * format), base64, or base58 (a wallet export).
 */
export function parseSecretKey(value: string): Uint8Array {
  const v = value.trim();
  let bytes: Uint8Array;
  if (v.startsWith("[")) bytes = Uint8Array.from(JSON.parse(v) as number[]);
  else if (/^[1-9A-HJ-NP-Za-km-z]+$/.test(v) && v.length >= 80 && v.length <= 90) bytes = base58Decode(v);
  else bytes = Uint8Array.from(Buffer.from(v, "base64"));
  if (bytes.length !== 64) throw new Error(`DEVNET_TREASURY_SECRET must be a 64-byte secret key (got ${bytes.length} bytes)`);
  return bytes;
}

/** A mock token: `key` is the mainnet mint it stands for ("USDC" for the demo dollar). */
export interface MockSpec {
  key: string;
  symbol: string;
  name: string;
  decimals: number;
}

export interface DemoLeg {
  coinId: string;
  symbol: string;
  name: string;
  weight: number;
  usdIn: number;
  /** The real mainnet mint, and the mock mint minted on devnet in its place. */
  mainnetMint: string;
  devnetMint: string;
  decimals: number;
  /** Tokens minted to the user (whole units), what a real Jupiter quote gives for usdIn. */
  amountOut: number;
  amountOutRaw: string;
  /** "jupiter": a live mainnet Jupiter quote; "price": the CoinGecko price (the quote failed). */
  amountSource: "jupiter" | "price";
  priceImpact: number | null;
  route: string[];
}

export interface DemoBuildResult {
  cluster: "devnet";
  categoryId: string;
  /** The theme's name, for the purchase record ("My baskets"). */
  categoryName: string;
  snapshotUpdatedAt: string;
  builtAt: string;
  userPublicKey: string;
  feePayer: string;
  input: { asset: "USDC"; mint: string; amountUsd: number; amount: number; amountRaw: string };
  legs: DemoLeg[];
  /** ONE legacy transaction, base64, signed by the treasury (fee payer and mint authority); the user signs second. */
  transaction: string;
  lastValidBlockHeight: number;
  balances: { usdc: number };
  warnings: string[];
}

export interface CashOutLeg {
  symbol: string;
  name: string;
  mainnetMint: string;
  devnetMint: string;
  /** Coins sold (whole units): what was asked, capped at what the wallet holds. */
  amount: number;
  amountRaw: string;
  /** Demo USDC paid for them: a live Jupiter mainnet quote (coin -> USDC), else the CoinGecko price. */
  usdOut: number;
  usdSource: "jupiter" | "price";
  /** The coin's token account is emptied, so it is closed (rent back to the treasury). */
  closesAccount: boolean;
}

export interface CashOutResult {
  cluster: "devnet";
  builtAt: string;
  userPublicKey: string;
  feePayer: string;
  legs: CashOutLeg[];
  /** Demo USDC the wallet receives. */
  usdcOut: number;
  usdcOutRaw: string;
  /** ONE legacy transaction, treasury-signed; the wallet signs second and sends it. */
  transaction: string;
  lastValidBlockHeight: number;
  warnings: string[];
}

export interface DemoHolding {
  coinId: string;
  symbol: string;
  name: string;
  mainnetMint: string;
  devnetMint: string;
  amount: number;
  amountRaw: string;
  decimals: number;
  /** Real mainnet price (CoinGecko, from the latest snapshot) and the holding's value at it. */
  priceUsd: number | null;
  valueUsd: number | null;
  /** Buyable themes whose current basket holds this coin. */
  themes: { id: string; name: string }[];
}

/** What the demo needs to know about a coin to price and name its mock (from the snapshot baskets). */
export interface CoinInfo {
  coinId: string;
  symbol: string;
  name: string;
  mint: string;
  priceUsd: number;
  decimals?: number | null;
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Devnet demo: the user pays play-money USDC to a treasury and receives mock coins minted by it. The coins,
 * weights and amounts come from the live mainnet engine (snapshot baskets + Jupiter quotes); only execution
 * happens on devnet. The treasury pays every fee and rent, so the user's wallet needs no SOL.
 */
export class DemoService {
  private readonly mintKeys = new Map<string, Promise<Keypair>>();
  private readonly ready = new Set<string>();
  private readonly creating = new Map<string, Promise<PublicKey>>();
  /** Every coin seen in a basket during this process's life (devnet mint -> coin), for the portfolio. */
  private readonly known = new Map<string, CoinInfo>();

  private constructor(
    readonly treasury: Keypair,
    private readonly secret: Uint8Array,
    private readonly chain: DemoChain,
    private readonly jup: QuoteSource,
    /** Mainnet mint accounts, for decimals the snapshot lacks. */
    private readonly mainnet: MintAccountSource,
    private readonly log: (msg: string) => void,
  ) {}

  static async create(secret: Uint8Array, chain: DemoChain, jup: QuoteSource, mainnet: MintAccountSource, log = (m: string) => console.log(`[demo] ${m}`)) {
    return new DemoService(await Keypair.fromSecretKey(secret), secret, chain, jup, mainnet, log);
  }

  get usdc(): MockSpec {
    return { key: "USDC", ...D.usdc };
  }

  /**
   * The mock mint's keypair is derived from the treasury secret and the mainnet mint, so the mainnet ->
   * devnet mapping needs no storage: it survives restarts and is the same on every instance.
   */
  mintKeypair(key: string): Promise<Keypair> {
    let k = this.mintKeys.get(key);
    if (!k) {
      const seed = createHmac("sha256", this.secret).update(`narrative-baskets demo mint v1:${key}`).digest();
      k = Keypair.fromSeed(Uint8Array.from(seed));
      this.mintKeys.set(key, k);
    }
    return k;
  }

  async devnetMint(key: string): Promise<PublicKey> {
    return (await this.mintKeypair(key)).publicKey;
  }

  /** Sign with every keypair given (the user's slot, if any, stays empty) and serialize, base64. */
  private async sign(tx: VersionedTransaction, signers: Keypair[]): Promise<string> {
    const msg = tx.message.serialize();
    for (const s of signers) tx.addSignature(s.publicKey, await s.signBytes(msg));
    return Buffer.from(tx.serialize()).toString("base64");
  }

  private async compile(instructions: TransactionInstruction[]): Promise<{ tx: VersionedTransaction; lastValidBlockHeight: number }> {
    const { blockhash, lastValidBlockHeight } = await this.chain.latestBlockhash();
    const msg = new TransactionMessage({ payerKey: this.treasury.publicKey, recentBlockhash: blockhash as Blockhash, instructions }).compileToLegacyMessage();
    return { tx: new VersionedTransaction(msg), lastValidBlockHeight };
  }

  /** Wait until `signature` is confirmed; throws if it failed or didn't land in time. */
  async confirm(signature: string, timeoutMs: number = D.confirmTimeoutMs): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const [s] = await this.chain.signatureStatuses([signature]);
      if (s?.err) throw new Error(`devnet transaction ${signature} failed: ${JSON.stringify(s.err)}`);
      if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return;
      await sleep(800);
    }
    throw new Error(`devnet transaction ${signature} not confirmed after ${Math.round(timeoutMs / 1000)} s`);
  }

  private async sendAndConfirm(instructions: TransactionInstruction[], extraSigners: Keypair[] = []): Promise<string> {
    const { tx } = await this.compile(instructions);
    const sig = await this.chain.sendTransaction(await this.sign(tx, [this.treasury, ...extraSigners]));
    await this.confirm(sig);
    return sig;
  }

  /** 503 when the treasury can no longer pay fees and rent. */
  private lastLowWarning = 0;

  /** Logs a clear warning (at most every 10 minutes) when the treasury runs low on devnet SOL. */
  warnIfLow(lamports: bigint, now = Date.now()): void {
    if (lamports >= BigInt(D.warnTreasuryLamports) || now - this.lastLowWarning < 600_000) return;
    this.lastLowWarning = now;
    const empty = lamports < BigInt(D.minTreasuryLamports);
    this.log(
      `WARNING: demo treasury ${empty ? "is OUT of" : "is low on"} devnet SOL: ${Number(lamports) / 1e9} SOL. ` +
        `Refill ${this.treasury.publicKey.toBase58()} at https://faucet.solana.com (devnet).`,
    );
  }

  /** Checks the treasury's balance and logs if it's low (run every few minutes by the server). */
  async checkTreasury(): Promise<bigint | null> {
    const lamports = await this.chain.lamports(this.treasury.publicKey.toBase58()).catch(() => null);
    if (lamports != null) this.warnIfLow(lamports);
    return lamports;
  }

  async assertFunded(): Promise<bigint> {
    const lamports = await this.chain.lamports(this.treasury.publicKey.toBase58());
    this.warnIfLow(lamports);
    if (lamports < BigInt(D.minTreasuryLamports)) {
      throw new DemoError(503, `The demo treasury is out of devnet SOL (${Number(lamports) / 1e9} SOL). Refill ${this.treasury.publicKey.toBase58()} at https://faucet.solana.com.`, {
        code: "treasury_empty",
        treasury: this.treasury.publicKey.toBase58(),
      });
    }
    return lamports;
  }

  /** Create the mock mint for `spec` if it doesn't exist yet (Token-2022, name and symbol on-chain). */
  ensureMint(spec: MockSpec): Promise<PublicKey> {
    if (this.ready.has(spec.key)) return this.devnetMint(spec.key);
    let p = this.creating.get(spec.key);
    if (!p) {
      p = (async () => {
        const kp = await this.mintKeypair(spec.key);
        const address = kp.publicKey.toBase58();
        const [exists] = await this.chain.exists([address]);
        if (!exists) {
          const meta: TokenMetadata = { name: spec.name, symbol: spec.symbol, uri: "" };
          const lamports = await this.chain.minimumBalance(MINT_WITH_POINTER_LEN + metadataExtensionLen(meta));
          try {
            const sig = await this.sendAndConfirm(createMintInstructions(this.treasury.publicKey, kp.publicKey, this.treasury.publicKey, spec.decimals, meta, lamports), [kp]);
            this.log(`created ${spec.symbol} mock mint ${address} for ${spec.key} (${sig})`);
          } catch (e) {
            // Another instance (or an earlier, unconfirmed attempt) may have created it meanwhile.
            const [now] = await this.chain.exists([address]);
            if (!now) throw e;
          }
        }
        this.ready.add(spec.key);
        return kp.publicKey;
      })().finally(() => this.creating.delete(spec.key));
      this.creating.set(spec.key, p);
    }
    return p;
  }

  private async usdcBalanceRaw(owner: string): Promise<bigint> {
    const usdcMint = (await this.devnetMint("USDC")).toBase58();
    const accounts = await this.chain.tokenAccounts(owner, TOKEN_2022_PROGRAM.toBase58());
    return accounts.filter((a) => a.mint === usdcMint).reduce((s, a) => s + a.raw, 0n);
  }

  /** Send `usdc` (default `faucetUsdc`) demo USDC to `owner` (the treasury mints it and pays for the token account). */
  async faucet(owner: string, usdc: number = D.faucetUsdc): Promise<{ signature: string; amount: number; balance: number; mint: string }> {
    await this.assertFunded();
    const user = new PublicKey(owner);
    const have = await this.usdcBalanceRaw(owner);
    if (have >= BigInt(D.faucetMaxBalanceUsdc * 1e6)) {
      throw new DemoError(422, `This wallet already holds ${Number(have) / 1e6} demo USDC; the faucet tops up wallets under ${D.faucetMaxBalanceUsdc}.`, { code: "faucet_balance_high" });
    }
    const mint = await this.ensureMint(this.usdc);
    const ata = await associatedTokenAddress(user, mint);
    const amount = BigInt(Math.round(usdc * 1e6));
    const signature = await this.sendAndConfirm([createAtaIdempotent(this.treasury.publicKey, ata, user, mint), mintTo(mint, ata, this.treasury.publicKey, amount)]);
    this.log(`faucet: ${usdc} USDC to ${owner} (${signature})`);
    return { signature, amount: usdc, balance: Number(have + amount) / 1e6, mint: mint.toBase58() };
  }

  private async decimalsOf(t: { mint: string; metrics?: { decimals?: number | null } }): Promise<number | null> {
    if (t.metrics?.decimals != null) return t.metrics.decimals;
    return (await this.mainnet.mintAuthorities(t.mint).catch(() => null))?.decimals ?? null;
  }

  /** Remember a coin (and its devnet mint) for the portfolio. */
  private async remember(c: CoinInfo): Promise<string> {
    const devnet = (await this.devnetMint(c.mint)).toBase58();
    this.known.set(devnet, c);
    return devnet;
  }

  /**
   * ONE transaction buying the `basket` in demo money: the user transfers `amountUsd` demo USDC to the
   * treasury, and the treasury mints each mock coin to the user (creating the token accounts). Each coin gets
   * amountUsd x its weight; the amount minted is what a live mainnet Jupiter quote gives for that much USDC.
   * The treasury signs (fee payer, mint authority); the user's wallet adds the second signature and sends.
   */
  async buildBuy(basket: BasketResult, snapshotUpdatedAt: string, req: { userPublicKey: string; categoryId: string; amountUsd: number }, now = Date.now()): Promise<DemoBuildResult> {
    if (basket.status !== "ok" || basket.tokens.length === 0) throw new DemoError(404, `${req.categoryId} has no orbit you can launch into right now`);
    await this.assertFunded();
    const user = new PublicKey(req.userPublicKey);
    const usdcMint = await this.ensureMint(this.usdc);

    const legsIn = basket.tokens.map((t) => {
      const usd = req.amountUsd * t.weight;
      return { t, usd, usdcRaw: BigInt(Math.floor(usd * 1e6)) };
    });
    const totalRaw = legsIn.reduce((s, l) => s + l.usdcRaw, 0n);
    const have = await this.usdcBalanceRaw(req.userPublicKey);
    if (have < totalRaw) {
      throw new DemoError(422, `Not enough demo USDC: this buy needs ${Number(totalRaw) / 1e6}, the wallet has ${Number(have) / 1e6}. Tap "Get ${D.faucetUsdc} demo USDC".`, {
        code: "insufficient_balance",
        asset: "USDC",
        needed: Number(totalRaw) / 1e6,
        available: Number(have) / 1e6,
      });
    }

    const warnings: string[] = [];
    const legs: DemoLeg[] = [];
    // Quotes go through the Jupiter client's own rate limiter; the mints are created in parallel meanwhile.
    const quotes = await Promise.all(
      legsIn.map(async ({ t, usd, usdcRaw }) => {
        const decimals = await this.decimalsOf(t);
        if (decimals == null) return { t, usd, usdcRaw, error: "unknown decimals" as const };
        const [mint, q] = await Promise.all([
          this.ensureMint({ key: t.mint, symbol: t.symbol.toUpperCase(), name: `${t.name} (demo)`, decimals }),
          this.jup.quote(config.usdcMint, t.mint, usdcRaw).catch(() => null),
        ]);
        return { t, usd, usdcRaw, decimals, mint, q };
      }),
    );

    const instructions: TransactionInstruction[] = [];
    const treasuryUsdc = await associatedTokenAddress(this.treasury.publicKey, usdcMint);
    const userUsdc = await associatedTokenAddress(user, usdcMint);
    instructions.push(createAtaIdempotent(this.treasury.publicKey, treasuryUsdc, this.treasury.publicKey, usdcMint));
    let paidRaw = 0n;
    for (const x of quotes) {
      if ("error" in x) {
        warnings.push(`${x.t.symbol}: left out (${x.error}).`);
        continue;
      }
      let raw: bigint;
      let source: DemoLeg["amountSource"] = "jupiter";
      if (x.q && BigInt(x.q.outAmount) > 0n) raw = BigInt(x.q.outAmount);
      else {
        source = "price";
        raw = BigInt(Math.floor((x.usd / x.t.priceUsd) * 10 ** x.decimals));
        warnings.push(`${x.t.symbol}: no Jupiter quote right now; amount from the CoinGecko price.`);
      }
      if (raw <= 0n) {
        warnings.push(`${x.t.symbol}: amount too small for this coin's share; left out.`);
        continue;
      }
      paidRaw += x.usdcRaw;
      const devnetMint = await this.remember({ coinId: x.t.coinId, symbol: x.t.symbol, name: x.t.name, mint: x.t.mint, priceUsd: x.t.priceUsd, decimals: x.decimals });
      const ata = await associatedTokenAddress(user, x.mint);
      instructions.push(createAtaIdempotent(this.treasury.publicKey, ata, user, x.mint), mintTo(x.mint, ata, this.treasury.publicKey, raw));
      legs.push({
        coinId: x.t.coinId,
        symbol: x.t.symbol,
        name: x.t.name,
        weight: x.t.weight,
        usdIn: round(x.usd, 2),
        mainnetMint: x.t.mint,
        devnetMint,
        decimals: x.decimals,
        amountOut: Number(raw) / 10 ** x.decimals,
        amountOutRaw: raw.toString(),
        amountSource: source,
        priceImpact: x.q?.priceImpactPct != null ? Number(x.q.priceImpactPct) : null,
        route: x.q?.routePlan.map((r) => r.swapInfo.label) ?? [],
      });
    }
    if (legs.length === 0) throw new DemoError(422, "None of the coins could be prepared", { code: "no_ready_swaps" });
    // The user pays only for the coins that are in the transaction.
    instructions.splice(1, 0, transferChecked(userUsdc, usdcMint, treasuryUsdc, user, paidRaw, D.usdc.decimals));

    const { tx, lastValidBlockHeight } = await this.compile(instructions);
    const size = tx.serialize().length;
    if (size > 1232) throw new DemoError(422, `transaction too large (${size} > 1232 bytes)`);
    const sim = await this.chain.simulate(Buffer.from(tx.serialize()).toString("base64"));
    if (sim.err) {
      const line = [...sim.logs].reverse().find((l) => /Error|failed|insufficient/i.test(l));
      throw new DemoError(422, `the demo transaction failed simulation: ${line ?? JSON.stringify(sim.err)}`, { code: "simulation_failed", logs: sim.logs.slice(-12) });
    }
    const transaction = await this.sign(tx, [this.treasury]);

    return {
      cluster: "devnet",
      categoryId: req.categoryId,
      categoryName: basket.category.name,
      snapshotUpdatedAt,
      builtAt: new Date(now).toISOString(),
      userPublicKey: req.userPublicKey,
      feePayer: this.treasury.publicKey.toBase58(),
      input: { asset: "USDC", mint: usdcMint.toBase58(), amountUsd: req.amountUsd, amount: Number(paidRaw) / 1e6, amountRaw: paidRaw.toString() },
      legs,
      transaction,
      lastValidBlockHeight,
      balances: { usdc: Number(have) / 1e6 },
      warnings,
    };
  }

  /**
   * ONE transaction selling demo coins back for demo USDC: the user burns each coin (closing its token
   * account when emptied, rent back to the treasury) and the treasury mints the demo USDC a live Jupiter
   * mainnet quote gives for them (the snapshot price if Jupiter can't quote). Amounts are capped at the
   * wallet's balance; coins it no longer holds are skipped. Treasury-signed, like a buy.
   */
  async buildCashOut(
    req: { userPublicKey: string; coins: { mainnetMint: string; amountRaw: string }[] },
    coinOf: (mainnetMint: string) => { symbol: string; name: string; priceUsd: number | null } | null,
    now = Date.now(),
  ): Promise<CashOutResult> {
    await this.assertFunded();
    const user = new PublicKey(req.userPublicKey);
    const usdcMint = await this.ensureMint(this.usdc);
    const accounts = await this.chain.tokenAccounts(req.userPublicKey, TOKEN_2022_PROGRAM.toBase58());
    const warnings: string[] = [];

    const wanted = await Promise.all(
      req.coins.map(async (c) => {
        const devnetMint = (await this.devnetMint(c.mainnetMint)).toBase58();
        const held = accounts.filter((a) => a.mint === devnetMint);
        const balance = held.reduce((sum, a) => sum + a.raw, 0n);
        const decimals = held[0]?.decimals ?? null;
        const asked = BigInt(c.amountRaw);
        const raw = asked < balance ? asked : balance;
        const info = coinOf(c.mainnetMint) ?? this.known.get(devnetMint) ?? null;
        const symbol = info?.symbol ?? "coin";
        if (raw <= 0n || decimals == null) {
          warnings.push(`${symbol}: none left in this wallet; skipped.`);
          return null;
        }
        if (raw < asked) warnings.push(`${symbol}: the wallet holds less than this orbit bought; selling what's there.`);
        const q = await this.jup.quote(c.mainnetMint, config.usdcMint, raw).catch(() => null);
        let usdRaw: bigint;
        let source: CashOutLeg["usdSource"] = "jupiter";
        if (q && BigInt(q.outAmount) > 0n) usdRaw = BigInt(q.outAmount);
        else if (info?.priceUsd) {
          source = "price";
          usdRaw = BigInt(Math.floor((Number(raw) / 10 ** decimals) * info.priceUsd * 1e6));
          warnings.push(`${symbol}: no Jupiter quote right now; priced at the CoinGecko price.`);
        } else {
          warnings.push(`${symbol}: no price right now; skipped.`);
          return null;
        }
        return { c, devnetMint, decimals, raw, balance, usdRaw, source, symbol, name: info?.name ?? symbol };
      }),
    );
    const legsIn = wanted.filter((x) => x !== null);
    if (legsIn.length === 0) throw new DemoError(422, "Nothing to cash out: this wallet holds none of these coins.", { code: "nothing_to_sell" });

    const instructions: TransactionInstruction[] = [];
    const legs: CashOutLeg[] = [];
    let usdcRaw = 0n;
    for (const x of legsIn) {
      const mint = new PublicKey(x.devnetMint);
      const ata = await associatedTokenAddress(user, mint);
      instructions.push(burnChecked(ata, mint, user, x.raw, x.decimals));
      const closes = x.raw === x.balance;
      if (closes) instructions.push(closeAccount(ata, this.treasury.publicKey, user));
      usdcRaw += x.usdRaw;
      legs.push({
        symbol: x.symbol,
        name: x.name,
        mainnetMint: x.c.mainnetMint,
        devnetMint: x.devnetMint,
        amount: Number(x.raw) / 10 ** x.decimals,
        amountRaw: x.raw.toString(),
        usdOut: Number(x.usdRaw) / 1e6,
        usdSource: x.source,
        closesAccount: closes,
      });
    }
    const userUsdc = await associatedTokenAddress(user, usdcMint);
    instructions.push(createAtaIdempotent(this.treasury.publicKey, userUsdc, user, usdcMint), mintTo(usdcMint, userUsdc, this.treasury.publicKey, usdcRaw));

    const { tx, lastValidBlockHeight } = await this.compile(instructions);
    const size = tx.serialize().length;
    if (size > 1232) throw new DemoError(422, `transaction too large (${size} > 1232 bytes)`);
    const sim = await this.chain.simulate(Buffer.from(tx.serialize()).toString("base64"));
    if (sim.err) {
      const line = [...sim.logs].reverse().find((l) => /Error|failed|insufficient/i.test(l));
      throw new DemoError(422, `the cash-out transaction failed simulation: ${line ?? JSON.stringify(sim.err)}`, { code: "simulation_failed", logs: sim.logs.slice(-12) });
    }
    return {
      cluster: "devnet",
      builtAt: new Date(now).toISOString(),
      userPublicKey: req.userPublicKey,
      feePayer: this.treasury.publicKey.toBase58(),
      legs,
      usdcOut: Number(usdcRaw) / 1e6,
      usdcOutRaw: usdcRaw.toString(),
      transaction: await this.sign(tx, [this.treasury]),
      lastValidBlockHeight,
      warnings,
    };
  }

  /**
   * The wallet's demo holdings, each valued at its real mainnet price. `coins`: every basket coin of the
   * current snapshot (fresh prices); coins bought earlier that have since left every basket keep their
   * last known price.
   */
  async portfolio(owner: string, coins: CoinInfo[], themesOf: (mainnetMint: string) => { id: string; name: string }[]) {
    for (const c of coins) await this.remember(c);
    const usdcMint = (await this.devnetMint("USDC")).toBase58();
    const accounts = await this.chain.tokenAccounts(owner, TOKEN_2022_PROGRAM.toBase58());
    const byMint = new Map<string, bigint>();
    for (const a of accounts) byMint.set(a.mint, (byMint.get(a.mint) ?? 0n) + a.raw);

    const holdings: DemoHolding[] = [];
    for (const [mint, raw] of byMint) {
      const c = this.known.get(mint);
      if (!c || raw === 0n) continue;
      const decimals = accounts.find((a) => a.mint === mint)!.decimals;
      const amount = Number(raw) / 10 ** decimals;
      holdings.push({
        coinId: c.coinId,
        symbol: c.symbol,
        name: c.name,
        mainnetMint: c.mint,
        devnetMint: mint,
        amount,
        amountRaw: raw.toString(),
        decimals,
        priceUsd: c.priceUsd || null,
        valueUsd: c.priceUsd ? round(amount * c.priceUsd, 4) : null,
        themes: themesOf(c.mint),
      });
    }
    holdings.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
    return {
      cluster: "devnet" as const,
      owner,
      usdc: Number(byMint.get(usdcMint) ?? 0n) / 1e6,
      holdings,
      totalUsd: round(holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0), 2),
      // Every coin it could map to a devnet mint: the app only takes a missing one of these as sold.
      knownMints: [...new Set([...this.known.values()].map((c) => c.mint))],
    };
  }

  async info() {
    const lamports = await this.chain.lamports(this.treasury.publicKey.toBase58()).catch(() => null);
    return {
      cluster: "devnet" as const,
      treasury: this.treasury.publicKey.toBase58(),
      treasurySol: lamports == null ? null : Number(lamports) / 1e9,
      usdcMint: (await this.devnetMint("USDC")).toBase58(),
      faucetUsdc: D.faucetUsdc,
    };
  }

  statuses(signatures: string[]): Promise<SignatureStatus[]> {
    return this.chain.signatureStatuses(signatures);
  }

  /** Create the mock mints of every buyable basket ahead of the first buy (sequential; errors are logged). */
  async prewarm(coins: CoinInfo[]): Promise<void> {
    try {
      await this.assertFunded();
      await this.ensureMint(this.usdc);
      for (const c of coins) {
        if (this.ready.has(c.mint)) continue;
        const decimals = c.decimals ?? (await this.mainnet.mintAuthorities(c.mint).catch(() => null))?.decimals;
        if (decimals == null) continue;
        await this.remember(c);
        await this.ensureMint({ key: c.mint, symbol: c.symbol.toUpperCase(), name: `${c.name} (demo)`, decimals });
      }
    } catch (e) {
      this.log(`prewarm stopped: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
