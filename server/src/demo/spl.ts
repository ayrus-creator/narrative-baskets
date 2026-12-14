import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

/**
 * The handful of Token-2022 / Associated Token Account instructions the devnet demo needs, encoded by
 * hand (no SPL token library is installed). Layouts follow the Token-2022 program
 * (https://github.com/solana-program/token-2022) and the SPL token-metadata interface.
 */

export const TOKEN_2022_PROGRAM = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/** A Token-2022 mint with only the MetadataPointer extension: 165 (base, padded) + 1 (account type) + 4 + 64 (TLV). */
export const MINT_WITH_POINTER_LEN = 234;
/** A Token-2022 token account with ImmutableOwner (what the ATA program creates): 165 + 1 + 4 + 0. */
export const TOKEN_ACCOUNT_LEN = 170;

const u64 = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
const borshString = (s: string) => {
  const bytes = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([len, bytes]);
};

/** Associated token account of `owner` for a Token-2022 `mint`. */
export async function associatedTokenAddress(owner: PublicKey, mint: PublicKey): Promise<PublicKey> {
  const [ata] = await PublicKey.findProgramAddress([owner.toBytes(), TOKEN_2022_PROGRAM.toBytes(), mint.toBytes()], ATA_PROGRAM);
  return ata;
}

/** ATA program CreateIdempotent (instruction 1): creates the account if it doesn't exist, paid by `payer`. */
export function createAtaIdempotent(payer: PublicKey, ata: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** MintTo (7): `amount` base units of `mint` into `destination`, signed by the mint authority. */
export function mintTo(mint: PublicKey, destination: PublicKey, authority: PublicKey, amount: bigint): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([7]), u64(amount)]),
  });
}

/** TransferChecked (12): `amount` base units from `source` to `destination`, signed by the source's owner. */
export function transferChecked(
  source: PublicKey,
  mint: PublicKey,
  destination: PublicKey,
  owner: PublicKey,
  amount: bigint,
  decimals: number,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([12]), u64(amount), Buffer.from([decimals])]),
  });
}

/** MetadataPointerExtension (39) / Initialize (0): the mint's metadata lives in the mint account itself. */
export function initializeMetadataPointer(mint: PublicKey, authority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data: Buffer.concat([Buffer.from([39, 0]), Buffer.from(authority.toBytes()), Buffer.from(mint.toBytes())]),
  });
}

/** InitializeMint2 (20), no freeze authority. */
export function initializeMint2(mint: PublicKey, decimals: number, mintAuthority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data: Buffer.concat([Buffer.from([20, decimals]), Buffer.from(mintAuthority.toBytes()), Buffer.from([0])]),
  });
}

/** sha256("spl_token_metadata_interface:initialize_account")[0..8]. */
export const METADATA_INITIALIZE_DISCRIMINATOR = createHash("sha256").update("spl_token_metadata_interface:initialize_account").digest().subarray(0, 8);

export interface TokenMetadata {
  name: string;
  symbol: string;
  uri: string;
}

/** Token-metadata interface Initialize, stored in the mint (Token-2022 reallocates the mint for it). */
export function initializeTokenMetadata(mint: PublicKey, updateAuthority: PublicKey, mintAuthority: PublicKey, m: TokenMetadata): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: updateAuthority, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: mintAuthority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([METADATA_INITIALIZE_DISCRIMINATOR, borshString(m.name), borshString(m.symbol), borshString(m.uri)]),
  });
}

/**
 * Bytes the TokenMetadata TLV entry adds to the mint: 4 (type + length) + update authority (32) + mint (32)
 * + three borsh strings + an empty additional-metadata vector (4).
 */
export function metadataExtensionLen(m: TokenMetadata): number {
  return 4 + 32 + 32 + borshString(m.name).length + borshString(m.symbol).length + borshString(m.uri).length + 4;
}

/**
 * The instructions creating a Token-2022 mint with on-chain name and symbol (metadata pointer to itself).
 * `lamports` must cover the final size, MINT_WITH_POINTER_LEN + metadataExtensionLen(m), since the
 * metadata initialization reallocates the account without taking more lamports.
 */
export function createMintInstructions(
  payer: PublicKey,
  mint: PublicKey,
  authority: PublicKey,
  decimals: number,
  m: TokenMetadata,
  lamports: number,
): TransactionInstruction[] {
  return [
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: mint, lamports, space: MINT_WITH_POINTER_LEN, programId: TOKEN_2022_PROGRAM }),
    initializeMetadataPointer(mint, authority),
    initializeMint2(mint, decimals, authority),
    initializeTokenMetadata(mint, authority, authority, m),
  ];
}

/** BurnChecked (15): the owner destroys `amount` base units from `account`. */
export function burnChecked(account: PublicKey, mint: PublicKey, owner: PublicKey, amount: bigint, decimals: number): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([15]), u64(amount), Buffer.from([decimals])]),
  });
}

/** CloseAccount (9): an empty token account is closed and its rent goes to `destination`. */
export function closeAccount(account: PublicKey, destination: PublicKey, owner: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([9]),
  });
}
