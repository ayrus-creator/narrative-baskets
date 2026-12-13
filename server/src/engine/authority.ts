import { PublicKey } from "@solana/web3.js";
import { config } from "../config.js";
import type { AccountSummary, ChainSource } from "../clients/types.js";
import { BRIDGES, MULTISIG_PROGRAMS, SYSTEM_PROGRAM } from "./knownPrograms.js";

/**
 * Who holds a mint or freeze authority.
 *  REVOKED         null, or the System Program
 *  BRIDGED         a verified bridge's mint PDA (pass, labelled, weight capped)
 *  MULTISIG        a Squads v3/v4 multisig (pass only with margin on every other gate, weight capped)
 *  SINGLE_WALLET   an on-curve address with no program data: one private key can mint/freeze (reject)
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

/** Classify one authority address read from the chain. Throws only if the chain cannot be read. */
export async function classifyAuthorityAddress(chain: ChainSource, address: string | null): Promise<AuthorityInfo> {
  if (address == null || address === SYSTEM_PROGRAM) {
    return { class: "REVOKED", address, source: "rpc", detail: "revoked (RPC)" };
  }
  const bridge = (await bridgeAuthorityPdas()).get(address);
  if (bridge) return { class: "BRIDGED", address, label: bridge, source: "rpc", detail: `bridged: ${bridge} (${short(address)})` };

  const [acct] = (await chain.accounts([address])) as [AccountSummary | null];
  const owner = acct?.owner ?? null;
  const ms = owner ? MULTISIG_BY_ID.get(owner) : undefined;
  if (ms) {
    return { class: "MULTISIG", address, label: ms.name, multisig: address, ownerProgram: owner, source: "rpc", detail: `multisig: ${ms.name} account ${short(address)}` };
  }

  const dataless = owner == null || owner === SYSTEM_PROGRAM;
  if (isOnCurve(address)) {
    if (dataless) return { class: "SINGLE_WALLET", address, ownerProgram: owner, source: "rpc", detail: `single wallet ${address}` };
    // On-curve but program-owned (e.g. an SPL Token native multisig created from a keypair).
    return { class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, source: "rpc", detail: `account ${short(address)} owned by program ${owner}` };
  }

  if (dataless) {
    const vault = await findMultisigForVault(chain, address);
    if (vault) {
      const name = MULTISIG_BY_ID.get(vault.program)!.name;
      return {
        class: "MULTISIG", address, label: name, multisig: vault.multisig, ownerProgram: owner, source: "rpc",
        detail: `multisig: ${name} vault ${short(address)} of ${short(vault.multisig)}`,
      };
    }
    return {
      class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, source: "rpc",
      detail: `PDA ${short(address)} with no data; deriving program not identified`,
    };
  }
  return { class: "UNKNOWN_PROGRAM", address, ownerProgram: owner, source: "rpc", detail: `PDA ${short(address)} owned by program ${owner}` };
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
