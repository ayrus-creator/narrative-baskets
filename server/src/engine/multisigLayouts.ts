import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";

/**
 * Account layouts for the multisig kinds that can hold a mint / freeze authority.
 * Each was checked against the program source or its on-chain Anchor IDL, and against
 * real mainnet accounts (see test/authorityClass.test.ts).
 */

const b58 = (b: Uint8Array) => new PublicKey(b).toBase58();
const DEFAULT_PUBKEY = "11111111111111111111111111111111";

export interface MultisigThreshold {
  /** Signatures required, as stored. */
  m: number;
  /** Number of signer slots / members. */
  n: number;
  /** Fewest distinct keys that can reach `m` (lower than m when a key is listed more than once). */
  effectiveM: number;
  signers: string[];
}

/** Fewest distinct keys whose occurrences add up to m. */
export function effectiveThreshold(m: number, signers: string[]): number {
  const counts = [...signers.reduce((acc, k) => acc.set(k, (acc.get(k) ?? 0) + 1), new Map<string, number>()).values()].sort((a, b) => b - a);
  let sum = 0;
  for (let i = 0; i < counts.length; i++) {
    sum += counts[i]!;
    if (sum >= m) return i + 1;
  }
  return Infinity; // m cannot be reached at all
}

/**
 * SPL Token / Token-2022 `Multisig` (355 bytes): m u8, n u8, is_initialized bool, signers [Pubkey; 11].
 * Byte layout confirmed against the RPC's jsonParsed view of real accounts (numRequiredSigners,
 * numValidSigners, signers). The token program's validate_owner matches signers per *position*
 * (`matched[position]`), so a key listed twice counts twice: hence `effectiveM`.
 */
export const SPL_MULTISIG_LEN = 355;
export function parseSplMultisig(data: Uint8Array): MultisigThreshold | null {
  if (data.length !== SPL_MULTISIG_LEN || data[2] !== 1) return null;
  const m = data[0]!;
  const n = data[1]!;
  if (n < 1 || n > 11 || m < 1 || m > n) return null;
  const signers = Array.from({ length: n }, (_, i) => b58(data.subarray(3 + 32 * i, 35 + 32 * i)));
  return { m, n, effectiveM: effectiveThreshold(m, signers), signers };
}

const anchorDisc = (name: string) => createHash("sha256").update(`account:${name}`).digest().subarray(0, 8);
const hasDisc = (data: Uint8Array, name: string) => Buffer.from(data.subarray(0, 8)).equals(anchorDisc(name));

export interface SquadsMultisig extends MultisigThreshold {
  /** v4 only: when set, this key alone can change members and threshold ("controlled multisig"). */
  configAuthority: string | null;
}

/**
 * Squads v4 `Multisig` (Anchor): create_key, config_authority, threshold u16, time_lock u32,
 * transaction_index u64, stale_transaction_index u64, rent_collector Option<Pubkey>, bump u8,
 * members Vec<{ key, permissions u8 }>. From programs/squads_multisig_program/src/state/multisig.rs
 * and the program's on-chain IDL. Only members with the Vote permission (1 << 1) count toward n.
 */
export function parseSquadsV4(data: Uint8Array): SquadsMultisig | null {
  if (data.length < 8 + 32 + 32 + 2 || !hasDisc(data, "Multisig")) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const config = b58(data.subarray(40, 72));
  const m = view.getUint16(72, true);
  let o = 72 + 2 + 4 + 8 + 8;
  o += 1 + (data[o] === 1 ? 32 : 0); // rent_collector
  o += 1; // bump
  const count = view.getUint32(o, true);
  o += 4;
  const voters: string[] = [];
  for (let i = 0; i < count; i++, o += 33) if ((data[o + 32]! & 0b10) !== 0) voters.push(b58(data.subarray(o, o + 32)));
  return { m, n: voters.length, effectiveM: effectiveThreshold(m, voters), signers: voters, configAuthority: config === DEFAULT_PUBKEY ? null : config };
}

/**
 * Squads v3 `Ms` (Anchor): threshold u16, authority_index u16, transaction_index u32,
 * ms_change_index u32, bump u8, create_key Pubkey, allow_external_execute bool, keys Vec<Pubkey>.
 * From the program's on-chain IDL (squads_mpl 1.3.0); the repo is archived.
 */
export function parseSquadsV3(data: Uint8Array): SquadsMultisig | null {
  if (data.length < 8 + 2 + 2 + 4 + 4 + 1 + 32 + 1 + 4 || !hasDisc(data, "Ms")) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const m = view.getUint16(8, true);
  let o = 8 + 2 + 2 + 4 + 4 + 1 + 32 + 1;
  const count = view.getUint32(o, true);
  o += 4;
  const keys = Array.from({ length: count }, (_, i) => b58(data.subarray(o + 32 * i, o + 32 * i + 32)));
  return { m, n: keys.length, effectiveM: effectiveThreshold(m, keys), signers: keys, configAuthority: null };
}
