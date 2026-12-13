import { PublicKey } from "@solana/web3.js";
import { config } from "../config.js";
import type { AccountSummary, ChainSource } from "../clients/types.js";
import { inflateSync } from "node:zlib";
import { BRIDGES, MULTISIG_PROGRAMS, SYSTEM_PROGRAM, TOKEN_PROGRAMS } from "./knownPrograms.js";
import { type MultisigThreshold, type SquadsMultisig, parseSplMultisig, parseSquadsV3, parseSquadsV4 } from "./multisigLayouts.js";

/**
 * Who holds a mint or freeze authority.
 *  REVOKED         null, or the System Program
 *  BRIDGED         a verified bridge's mint PDA (pass, labelled, weight capped)
 *  MULTISIG        a Squads v3/v4 or SPL Token multisig needing >= 2 distinct signers
 *                  (pass only with margin on every other gate, weight capped)
 *  SINGLE_WALLET   an on-curve address with no program data, or a multisig one key can satisfy (reject)
 *  UNKNOWN_PROGRAM anything else; the owner program is recorded (reject)
 *  UNRESOLVED      the lookup itself failed (reject)
 */
export type AuthorityClass = "REVOKED" | "BRIDGED" | "MULTISIG" | "SINGLE_WALLET" | "UNKNOWN_PROGRAM" | "UNRESOLVED";

export const PASSING_CLASSES: ReadonlySet<AuthorityClass> = new Set(["REVOKED", "BRIDGED", "MULTISIG"]);

export interface AuthorityInfo {
  class: AuthorityClass;
  /** The authority address (null when revoked to null or not known). */
  address: string | null;
  /** Bridge or multisig program name for BRIDGED / MULTISIG. */
  label?: string;
  /** Multisig account the vault belongs to (MULTISIG via vault derivation). */
  multisig?: string;
  /** Program that owns the authority account (recorded for UNKNOWN_PROGRAM). */
  ownerProgram?: string | null;
  /** Program name from its on-chain Anchor IDL, when it publishes one (UNKNOWN_PROGRAM). */
  ownerProgramName?: string;
  /** Multisig threshold, when the holder is a multisig. */
  threshold?: { m: number; n: number; effectiveM: number };
  /** Where the answer came from. */
  source: "coingecko" | "rpc" | "none";
  /** One-line explanation. */
  detail: string;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

let bridgePdas: Promise<Map<string, string>> | undefined;
/** address -> bridge name, derived once from the verified program IDs and seeds. */
export function bridgeAuthorityPdas(): Promise<Map<string, string>> {
  bridgePdas ??= (async () => {
    const m = new Map<string, string>();
    for (const b of BRIDGES) {
      const [pda] = await PublicKey.findProgramAddress(
        b.seeds.map((s) => new TextEncoder().encode(s)),
        new PublicKey(b.programId),
      );
      m.set(pda.toBase58(), b.name);
    }
    return m;
  })();
  return bridgePdas;
}

export const isOnCurve = (address: string): boolean => PublicKey.isOnCurve(new PublicKey(address).toBytes());

/** Vault PDAs of a multisig account for indexes 0..maxVaultIndex. */
export async function multisigVaults(programId: string, multisig: string): Promise<string[]> {
  const prog = MULTISIG_PROGRAMS.find((p) => p.programId === programId);
  if (!prog) return [];
  const ms = new PublicKey(multisig).toBytes();
  const out: string[] = [];
  for (let i = 0; i <= prog.maxVaultIndex; i++) {
    const [pda] = await PublicKey.findProgramAddress(prog.vaultSeeds(ms, i), new PublicKey(prog.programId));
    out.push(pda.toBase58());
  }
  return out;
}

const MULTISIG_BY_ID = new Map(MULTISIG_PROGRAMS.map((p) => [p.programId, p]));

/**
 * Find the Squads multisig a vault PDA belongs to. A vault holds no data (System-owned or
 * absent), so it cannot be identified from its own account: read its recent transactions, take
 * the accounts owned by a Squads program, derive their vault PDAs and look for an exact match.
 */
async function findMultisigForVault(chain: ChainSource, address: string): Promise<{ program: string; multisig: string } | null> {
  const A = config.authority;
  const sigs = await chain.signatures(address, A.historySignatures);
  for (const sig of sigs.slice(0, A.historyTransactions)) {
    const keys = await chain.transactionAccountKeys(sig);
    if (!keys || !keys.some((k) => MULTISIG_BY_ID.has(k))) continue;
    const candidates = keys.filter((k) => k !== address && !MULTISIG_BY_ID.has(k));
    const owners = await chain.accounts(candidates);
    for (let i = 0; i < candidates.length; i++) {
      const owner = owners[i]?.owner;
      if (!owner || !MULTISIG_BY_ID.has(owner)) continue;
      if ((await multisigVaults(owner, candidates[i]!)).includes(address)) return { program: owner, multisig: candidates[i]! };
    }
  }
  return null;
}

const mOfN = (t: MultisigThreshold) => `${t.m}-of-${t.n}${t.effectiveM < t.m ? `, ${t.effectiveM} distinct key(s) suffice` : ""}`;

/** Anchor IDL name of a program, read from its on-chain IDL account (null if none). */
export async function anchorIdlName(chain: ChainSource, programId: string): Promise<string | null> {
  try {
    const pid = new PublicKey(programId);
    const [base] = await PublicKey.findProgramAddress([], pid);
    const idlAddr = (await PublicKey.createWithSeed(base, "anchor:idl", pid)).toBase58();
    const acct = await chain.accountData(idlAddr);
    if (!acct || acct.owner !== programId || acct.data.length < 44) return null;
    const len = new DataView(acct.data.buffer, acct.data.byteOffset).getUint32(40, true);
    const idl = JSON.parse(inflateSync(acct.data.subarray(44, 44 + len)).toString()) as { name?: string; metadata?: { name?: string } };
    return idl.name ?? idl.metadata?.name ?? null;
  } catch {
    return null;
  }
}

const MAX_DEPTH = 2;

/**
 * Decide between MULTISIG and SINGLE_WALLET from a multisig's threshold. A Squads v4 "controlled"
 * multisig (config_authority set) can be rewritten by that one key, so the result is whatever
 * that key classifies as.
 */
async function fromThreshold(
  chain: ChainSource,
  base: Pick<AuthorityInfo, "address" | "ownerProgram" | "multisig">,
  kind: string,
  t: MultisigThreshold & { configAuthority?: string | null },
  where: string,
  depth: number,
): Promise<AuthorityInfo> {
  const threshold = { m: t.m, n: t.n, effectiveM: t.effectiveM };
  if (t.effectiveM < 2) {
    return { ...base, class: "SINGLE_WALLET", label: kind, threshold, source: "rpc", detail: `${kind} ${mOfN(t)} ${where}: one key can sign` };
  }
  if (t.configAuthority) {
    const ctl = depth < MAX_DEPTH ? await classifyAuthorityAddress(chain, t.configAuthority, depth + 1) : null;
    if (!ctl || ctl.class !== "MULTISIG") {
      return {
        ...base, class: ctl?.class === "SINGLE_WALLET" ? "SINGLE_WALLET" : "UNKNOWN_PROGRAM", label: kind, threshold, source: "rpc",
        detail: `${kind} ${mOfN(t)} ${where} is controlled by config authority ${short(t.configAuthority)} (${ctl?.detail ?? "not resolved"})`,
      };
    }
  }
  return { ...base, class: "MULTISIG", label: kind, threshold, source: "rpc", detail: `multisig: ${kind} ${mOfN(t)} ${where}` };
}

function parseSquads(programId: string, data: Uint8Array): SquadsMultisig | null {
  const name = MULTISIG_BY_ID.get(programId)?.name;
  return name === "Squads v4" ? parseSquadsV4(data) : name === "Squads v3" ? parseSquadsV3(data) : null;
}

/** Classify one authority address read from the chain. Throws only if the chain cannot be read. */
export async function classifyAuthorityAddress(chain: ChainSource, address: string | null, depth = 0): Promise<AuthorityInfo> {
  if (address == null || address === SYSTEM_PROGRAM) {
    return { class: "REVOKED", address, source: "rpc", detail: "revoked (RPC)" };
  }
  const bridge = (await bridgeAuthorityPdas()).get(address);
  if (bridge) return { class: "BRIDGED", address, label: bridge, source: "rpc", detail: `bridged: ${bridge} (${short(address)})` };

  const [acct] = (await chain.accounts([address])) as [AccountSummary | null];
  const owner = acct?.owner ?? null;

  // The authority is a Squads multisig account itself.
  const ms = owner ? MULTISIG_BY_ID.get(owner) : undefined;
  if (ms) {
    const data = await chain.accountData(address);
    const t = data ? parseSquads(ms.programId, data.data) : null;
    if (!t) return { class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, source: "rpc", detail: `${ms.name} account ${short(address)} is not a multisig` };
    return fromThreshold(chain, { address, ownerProgram: owner, multisig: address }, ms.name, t, `account ${short(address)}`, depth);
  }

  // SPL Token / Token-2022 native multisig.
  if (owner && TOKEN_PROGRAMS.has(owner) && acct?.space === 355) {
    const data = await chain.accountData(address);
    const t = data ? parseSplMultisig(data.data) : null;
    if (t) return fromThreshold(chain, { address, ownerProgram: owner, multisig: address }, TOKEN_PROGRAMS.get(owner)!, t, `account ${short(address)}`, depth);
  }

  const dataless = owner == null || owner === SYSTEM_PROGRAM;
  if (isOnCurve(address)) {
    if (dataless) return { class: "SINGLE_WALLET", address, ownerProgram: owner, source: "rpc", detail: `single wallet ${address}` };
    // On-curve but owned by a program we do not recognise.
    return unknownProgram(chain, address, owner!, `account ${short(address)}`);
  }

  if (dataless) {
    const vault = await findMultisigForVault(chain, address);
    if (vault) {
      const p = MULTISIG_BY_ID.get(vault.program)!;
      const data = await chain.accountData(vault.multisig);
      const t = data ? parseSquads(vault.program, data.data) : null;
      const where = `vault ${short(address)} of ${short(vault.multisig)}`;
      if (!t) return { class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, multisig: vault.multisig, source: "rpc", detail: `${p.name} ${where}: multisig account unreadable` };
      return fromThreshold(chain, { address, ownerProgram: owner, multisig: vault.multisig }, p.name, t, where, depth);
    }
    return {
      class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, source: "rpc",
      detail: `PDA ${short(address)} with no data; deriving program not identified`,
    };
  }
  return unknownProgram(chain, address, owner!, `PDA ${short(address)}`);
}

async function unknownProgram(chain: ChainSource, address: string, owner: string, what: string): Promise<AuthorityInfo> {
  const name = await anchorIdlName(chain, owner);
  return {
    class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, ...(name ? { ownerProgramName: name } : {}), source: "rpc",
    detail: `${what} owned by program ${owner}${name ? ` (Anchor IDL: ${name})` : ""}`,
  };
}

/** Classifies authorities with an in-memory memo on top of the chain source's own cache. */
export class AuthorityInspector {
  private memo = new Map<string, Promise<AuthorityInfo>>();
  constructor(readonly chain: ChainSource) {}

  classify(address: string | null): Promise<AuthorityInfo> {
    const key = address ?? "<null>";
    let p = this.memo.get(key);
    if (!p) {
      p = classifyAuthorityAddress(this.chain, address);
      p.catch(() => this.memo.delete(key));
      this.memo.set(key, p);
    }
    return p;
  }
}

/** How a token's two authorities combine: worst class wins; the label drives caps and margin. */
export type AuthorityLabel = "revoked" | "bridged" | "multisig";

export function combinedLabel(mint: AuthorityInfo, freeze: AuthorityInfo): AuthorityLabel | null {
  const cls = [mint.class, freeze.class];
  if (cls.some((c) => !PASSING_CLASSES.has(c))) return null;
  if (cls.includes("MULTISIG")) return "multisig";
  if (cls.includes("BRIDGED")) return "bridged";
  return "revoked";
}
