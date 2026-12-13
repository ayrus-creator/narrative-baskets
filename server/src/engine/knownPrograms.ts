/**
 * Program IDs and PDA seeds used to classify mint / freeze authorities.
 * Every entry was checked against an official source AND against mainnet:
 * the derived PDA matches a real token's authority (see test/authorityClass.test.ts).
 * Do not add entries without both.
 */

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

/** SPL Token programs (their native Multisig account can hold an authority). */
export const TOKEN_PROGRAMS = new Map([
  ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "SPL Token multisig"],
  ["TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "Token-2022 multisig"],
]);

export interface BridgeAuthority {
  /** Human-readable bridge name shown in output. */
  name: string;
  programId: string;
  /** UTF-8 seeds of the PDA that is the mint authority of every token the bridge wraps. */
  seeds: string[];
  source: string;
}

export const BRIDGES: BridgeAuthority[] = [
  {
    name: "Wormhole Token Bridge (Portal)",
    // https://wormhole.com/docs/reference/contract-addresses/ (Wrapped Token Transfers, Mainnet, Solana)
    programId: "wormDTUJ6AWPNvk59vGQbDvGJmqbDTdgWgAqcLBCgUb",
    // solana/modules/token_bridge/program/src/accounts.rs:
    //   pub type MintSigner<'b> = Derive<Info<'b>, "mint_signer">;
    // Derives to BCD75RNBHrJJpW4dXVagL5mPjzRLnVZq4YirJdjEYMV7, the mint authority of Wormhole WETH (7vfCXTU…).
    seeds: ["mint_signer"],
    source: "https://github.com/wormhole-foundation/wormhole/blob/main/solana/modules/token_bridge/program/src/accounts.rs",
  },
  // Not listed, on purpose:
  //  - Wormhole NTT and LayerZero OFT: each token deploys its own program (or its own PDA under a
  //    per-token config), so there is no single program + seed to match. Such tokens classify as
  //    UNKNOWN_PROGRAM with the owner program recorded.
  //  - Allbridge, deBridge: no official source found that states a Solana program ID plus a fixed
  //    mint-authority seed.
];

export interface MultisigProgram {
  name: string;
  programId: string;
  /** Vault (signing authority) PDA seeds for a multisig account and index. */
  vaultSeeds: (multisig: Uint8Array, index: number) => Uint8Array[];
  /** Vault indexes tried when matching an authority to a multisig. */
  maxVaultIndex: number;
  source: string;
}

const utf8 = (s: string) => new TextEncoder().encode(s);
const u8 = (n: number) => Uint8Array.of(n);
const u32le = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
};

export const MULTISIG_PROGRAMS: MultisigProgram[] = [
  {
    name: "Squads v4",
    // README.md "Solana Mainnet-beta: SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf"; lib.rs declare_id!
    programId: "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf",
    // sdk/multisig/src/pda.ts getVaultPda: [SEED_PREFIX="multisig", multisigPda, SEED_VAULT="vault", toU8Bytes(index)]
    vaultSeeds: (ms, i) => [utf8("multisig"), ms, utf8("vault"), u8(i)],
    maxVaultIndex: 15,
    source: "https://github.com/Squads-Protocol/v4/blob/main/sdk/multisig/src/pda.ts",
  },
  {
    name: "Squads v3",
    // README.md "Squads V3 on-chain program: SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu"
    programId: "SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu",
    // sdk/src/address.ts getAuthorityPDA: ["squad", msPDA, authorityIndex as u32 LE, "authority"]
    vaultSeeds: (ms, i) => [utf8("squad"), ms, u32le(i), utf8("authority")],
    maxVaultIndex: 15,
    source: "https://github.com/Squads-Protocol/squads-mpl/blob/main/sdk/src/address.ts",
  },
];
