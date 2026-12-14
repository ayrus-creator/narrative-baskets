import { getPrimarySkrDomain, getSkrDomains } from "@solana-mobile/skr-domain";
import { getSeekerGenesisTokens } from "@solana-mobile/skr-genesis-token";
import { address, createSolanaRpc } from "@solana/kit";
import { config } from "../config.js";

/**
 * Seeker identity of a wallet, read from MAINNET (also in Demo mode: a Seeker owner's address is the same on
 * devnet): whether it holds a Seeker Genesis Token, and its .skr name. Uses Solana Mobile's own packages
 * (docs.solanamobile.com, "Detecting Seeker users" and ".skr domains"): @solana-mobile/skr-genesis-token checks
 * each Token-2022 mint's group membership; @solana-mobile/skr-domain reads the AllDomains .skr records.
 */
export interface SeekerIdentity {
  owner: string;
  /** Holds a Seeker Genesis Token. */
  seeker: boolean;
  /** The SGT mint (the docs: dedupe perks on the mint, since SGTs can move between wallets). */
  sgtMint: string | null;
  /** "alice.skr": the wallet's primary .skr name, else any .skr name it owns. */
  skrName: string | null;
  checkedAt: string;
}

export interface IdentityLookup {
  sgtMints(owner: string): Promise<string[]>;
  primarySkr(owner: string): Promise<string | null>;
  allSkr(owner: string): Promise<string[]>;
}

/** The real lookups over a mainnet RPC (SOLANA_RPC_URL, else the public endpoint). */
export function mainnetLookup(url: string = process.env.SOLANA_RPC_URL ?? config.solanaRpc.url): IdentityLookup {
  const rpc = createSolanaRpc(url);
  return {
    sgtMints: async (owner) => (await getSeekerGenesisTokens(rpc, address(owner))).map((t) => t.mint as string),
    primarySkr: (owner) => getPrimarySkrDomain(rpc, address(owner)),
    allSkr: (owner) => getSkrDomains(rpc, address(owner)),
  };
}

const withSuffix = (n: string) => (n.endsWith(".skr") ? n : `${n}.skr`);

export class IdentityService {
  private readonly cache = new Map<string, { at: number; value: Promise<SeekerIdentity> }>();
  constructor(
    private readonly lookup: IdentityLookup,
    private readonly ttlMs = 10 * 60_000,
    private readonly log: (m: string) => void = (m) => console.log(`[identity] ${m}`),
  ) {}

  /** Never throws: a failed lookup is "not a Seeker, no name" (and is not cached for long). */
  get(owner: string, now = Date.now()): Promise<SeekerIdentity> {
    const hit = this.cache.get(owner);
    if (hit && now - hit.at < this.ttlMs) return hit.value;
    if (this.cache.size > 5_000) this.cache.clear();
    const value = this.read(owner, now);
    this.cache.set(owner, { at: now, value });
    return value;
  }

  private async read(owner: string, now: number): Promise<SeekerIdentity> {
    let failed = false;
    const soft = async <T>(what: string, p: Promise<T>, dflt: T): Promise<T> => {
      try {
        return await p;
      } catch (e) {
        failed = true;
        this.log(`${what} for ${owner} failed: ${e instanceof Error ? e.message : String(e)}`);
        return dflt;
      }
    };
    const [mints, primary] = await Promise.all([soft("SGT lookup", this.lookup.sgtMints(owner), []), soft("primary .skr", this.lookup.primarySkr(owner), null)]);
    // getSkrDomains uses getProgramAccounts (some RPCs refuse it): only when there's no primary name.
    const name = primary ?? (await soft(".skr names", this.lookup.allSkr(owner), [] as string[]))[0] ?? null;
    // Retry a failed lookup after a minute instead of the full TTL.
    if (failed) this.cache.set(owner, { at: now - this.ttlMs + 60_000, value: Promise.resolve(result()) });
    return result();
    function result(): SeekerIdentity {
      return { owner, seeker: mints.length > 0, sgtMint: mints[0] ?? null, skrName: name ? withSuffix(name) : null, checkedAt: new Date(now).toISOString() };
    }
  }
}
