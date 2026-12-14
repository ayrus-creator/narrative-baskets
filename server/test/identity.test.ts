import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSignInMessage } from "@solana/wallet-standard-util";
import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { IdentityService, type IdentityLookup } from "../src/identity/seeker.js";
import { SIWS_DOMAIN, SiwsService, type SignInPayload } from "../src/identity/siws.js";
import { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

const OWNER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

function lookup(o: Partial<IdentityLookup> = {}): IdentityLookup & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    sgtMints: async (w) => (calls.push(`sgt:${w}`), o.sgtMints ? o.sgtMints(w) : []),
    primarySkr: async (w) => (calls.push(`primary:${w}`), o.primarySkr ? o.primarySkr(w) : null),
    allSkr: async (w) => (calls.push(`all:${w}`), o.allSkr ? o.allSkr(w) : []),
  };
}

describe("Seeker identity", () => {
  it("SGT holder with a primary .skr name; cached", async () => {
    const l = lookup({ sgtMints: async () => ["SgtMint"], primarySkr: async () => "alice" });
    const s = new IdentityService(l, 60_000, () => {});
    const r = await s.get(OWNER, 1_000);
    expect(r).toMatchObject({ owner: OWNER, seeker: true, sgtMint: "SgtMint", skrName: "alice.skr" });
    await s.get(OWNER, 2_000);
    expect(l.calls.filter((c) => c.startsWith("sgt"))).toHaveLength(1);
    // No getProgramAccounts scan when there is a primary name.
    expect(l.calls.some((c) => c.startsWith("all"))).toBe(false);
  });

  it("falls back to any owned .skr name; a failed lookup is not a Seeker and is retried soon", async () => {
    const l = lookup({ sgtMints: async () => Promise.reject(new Error("rpc down")), allSkr: async () => ["bob.skr"] });
    const s = new IdentityService(l, 600_000, () => {});
    expect(await s.get(OWNER, 0)).toMatchObject({ seeker: false, sgtMint: null, skrName: "bob.skr" });
    await s.get(OWNER, 30_000);
    expect(l.calls.filter((c) => c.startsWith("sgt"))).toHaveLength(1);
    await s.get(OWNER, 61_000);
    expect(l.calls.filter((c) => c.startsWith("sgt"))).toHaveLength(2);
  });
});

/** A wallet signing a SIWS payload the way an MWA wallet does. */
function walletSign(payload: SignInPayload) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = new Uint8Array(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
  const address = getBase58Decoder().decode(raw);
  const message = createSignInMessage({ ...payload, address });
  const signature = new Uint8Array(sign(null, message, privateKey));
  return { address, result: { address: b64(raw), signed_message: b64(message), signature: b64(signature), signature_type: "ed25519" } };
}

describe("Sign In With Solana", () => {
  it("verifies a signed payload once, and refuses a reused nonce, a tampered message, an expired payload", () => {
    const siws = new SiwsService();
    const p = siws.payload(1_000);
    expect(p.domain).toBe(SIWS_DOMAIN);
    const w = walletSign(p);
    expect(siws.verify(p, w.result, 2_000)).toBe(w.address);
    expect(() => siws.verify(p, w.result, 3_000)).toThrow(/nonce/);

    const p2 = siws.payload(1_000);
    const w2 = walletSign(p2);
    const bad = { ...w2.result, signature: b64(new Uint8Array(64)) };
    expect(() => siws.verify(p2, bad, 2_000)).toThrow(/doesn't match/);

    const p3 = siws.payload(0);
    expect(() => siws.verify(p3, walletSign(p3).result, 11 * 60_000)).toThrow(/expired/);
  });
});

describe("identity, SIWS and fx routes", () => {
  const d = fixtureDeps("solana-meme-coins");
  const snapshots = new SnapshotService(d, { file: join(mkdtempSync(join(tmpdir(), "nb-id-")), "s.json"), log: () => {} });
  const identity = new IdentityService(lookup({ sgtMints: async () => ["SgtMint"], primarySkr: async () => "alice" }), 60_000, () => {});
  const app = createApp({ ...d, identity, fxRates: async () => ({ usd: 1, inr: 84.5, eur: 0.92 }) }, snapshots);

  it("GET /identity/:owner", async () => {
    const r = await app.request(`/identity/${OWNER}`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ seeker: true, skrName: "alice.skr" });
    expect((await app.request("/identity/not-an-address")).status).toBe(400);
  });

  it("GET /siws/payload then POST /siws/verify", async () => {
    const payload = (await (await app.request("/siws/payload")).json()) as SignInPayload;
    const w = walletSign(payload);
    const post = (body: unknown) => app.request("/siws/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post({ payload, result: w.result });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ verified: true, address: w.address, identity: { seeker: true } });
    expect((await post({ payload, result: w.result })).status).toBe(401);
  });

  it("GET /fx", async () => {
    expect(await (await app.request("/fx")).json()).toEqual({ base: "usd", rates: { usd: 1, inr: 84.5, eur: 0.92 } });
  });
});
