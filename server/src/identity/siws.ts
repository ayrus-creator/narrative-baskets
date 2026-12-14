import { randomBytes } from "node:crypto";
import { getBase58Decoder } from "@solana/kit";
import { verifySignIn } from "@solana/wallet-standard-util";
import type { SolanaSignInInput } from "@solana/wallet-standard-features";

/**
 * Sign In With Solana (SIWS) through Mobile Wallet Adapter's `authorize` with `sign_in_payload`: the server
 * issues a one-time payload (nonce, issued/expiry times, domain), the wallet signs it while connecting, the
 * server verifies the signature and the payload and spends the nonce.
 */
export const SIWS_DOMAIN = "ayrus-creator.github.io";
export const SIWS_URI = "https://ayrus-creator.github.io";
const TTL_MS = 10 * 60_000;

export interface SignInPayload {
  domain: string;
  statement: string;
  uri: string;
  version: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

/** MWA's sign_in_result, as the app forwards it (all base64). */
export interface SignInResult {
  address: string;
  signed_message: string;
  signature: string;
  signature_type?: string;
}

export class SiwsError extends Error {
  constructor(message: string) {
    super(message);
  }
}

const b58 = getBase58Decoder();
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

export class SiwsService {
  private readonly nonces = new Map<string, number>();

  payload(now = Date.now()): SignInPayload {
    for (const [n, exp] of this.nonces) if (exp < now) this.nonces.delete(n);
    if (this.nonces.size > 20_000) this.nonces.clear();
    const nonce = randomBytes(12).toString("hex");
    this.nonces.set(nonce, now + TTL_MS);
    return {
      domain: SIWS_DOMAIN,
      statement: "Sign in to Narrative Baskets. This signs a message only: no transaction, no fee.",
      uri: SIWS_URI,
      version: "1",
      nonce,
      issuedAt: new Date(now).toISOString(),
      expirationTime: new Date(now + TTL_MS).toISOString(),
    };
  }

  /** The signer's address (base58), or a SiwsError. Spends the nonce. */
  verify(payload: SignInPayload, result: SignInResult, now = Date.now()): string {
    const exp = this.nonces.get(payload?.nonce);
    if (exp == null) throw new SiwsError("unknown or already used sign-in nonce");
    if (exp < now) throw new SiwsError("the sign-in request expired");
    if (payload.domain !== SIWS_DOMAIN) throw new SiwsError("wrong sign-in domain");
    if (!result || typeof result.address !== "string" || typeof result.signed_message !== "string" || typeof result.signature !== "string") {
      throw new SiwsError("missing sign-in result");
    }
    const publicKey = fromB64(result.address);
    const input: SolanaSignInInput = { ...payload };
    const ok = verifySignIn(input, {
      account: { address: b58.decode(publicKey), publicKey, chains: [], features: [] },
      signedMessage: fromB64(result.signed_message),
      signature: fromB64(result.signature),
    });
    if (!ok) throw new SiwsError("the sign-in signature or message doesn't match");
    this.nonces.delete(payload.nonce);
    return b58.decode(publicKey);
  }
}
