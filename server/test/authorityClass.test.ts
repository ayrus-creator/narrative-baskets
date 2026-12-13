import { describe, expect, it } from "vitest";
import type { ChainSource, OnchainPools, OnchainTokenInfo, OnchainTopHolders } from "../src/clients/types.js";
import { type GetAccountInfoResponse, parseMintAccount } from "../src/clients/solanaRpc.js";
import { config } from "../src/config.js";
import { AuthorityInspector, bridgeAuthorityPdas, isOnCurve, multisigVaults } from "../src/engine/authority.js";
import { MULTISIG_PROGRAMS, SYSTEM_PROGRAM } from "../src/engine/knownPrograms.js";
import { applyMultisigMargin, marginShortfalls, onchainChecks, resolveTokenAuthority, runSafety } from "../src/engine/safety.js";
import { NOW, fixture, market } from "./helpers.js";

/** Real mainnet RPC responses, recorded with scripts/captureAuthorityFixtures.ts. */
const fx = fixture<{ cases: Record<string, string>; calls: Record<string, unknown> }>("rpc/authority-cases.json");
const C = fx.cases;

function replayChain(): ChainSource & { calls: string[] } {
  const calls: string[] = [];
  const get = async <T>(k: string): Promise<T> => {
    calls.push(k);
    if (!(k in fx.calls)) throw new Error(`no fixture for ${k}`);
    return fx.calls[k] as T;
  };
  return {
    calls,
    mintAuthorities: (m) => get(`mintAuthorities:${m}`),
    accounts: (as) => Promise.all(as.map((a) => get<null>(`account:${a}`))),
    signatures: (a, n) => get(`signatures:${a}:${n}`),
    transactionAccountKeys: (s) => get(`txKeys:${s}`),
    accountData: async (a) => {
      const r = await get<{ owner: string; data64: string } | null>(`data:${a}`);
      return r ? { owner: r.owner, data: Buffer.from(r.data64, "base64") } : null;
    },
  };
}
const resolve = (mint: string, cgMint: string | null = null, cgFreeze: string | null = null, chain = replayChain()) =>
  resolveTokenAuthority(mint, cgMint, cgFreeze, new AuthorityInspector(chain));

const SQUADS_V4 = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const WORMHOLE_MINT_SIGNER = "BCD75RNBHrJJpW4dXVagL5mPjzRLnVZq4YirJdjEYMV7";

describe("parseMintAccount (real Solana RPC responses)", () => {
  const rpcFx = (name: string) => parseMintAccount(fixture<GetAccountInfoResponse>(`rpc/${name}.json`));
  it("reads revoked authorities as null (BONK)", () => {
    expect(rpcFx("bonk-revoked")).toMatchObject({ mintAuthority: null, freezeAuthority: null, program: "spl-token", decimals: 5 });
  });
  it("handles Token-2022 mints (HOLO: mint active, freeze revoked)", () => {
    expect(rpcFx("holo-token2022-mint-active")).toMatchObject({ mintAuthority: "69RX85eQoEsnZvXGmLNjYcWgVkp9r2JjahVm99KbJETU", freezeAuthority: null, program: "spl-token-2022" });
  });
  it("returns null for an account that is not a mint", () => {
    expect(rpcFx("wallet-not-a-mint")).toBeNull();
  });
});

describe("PDA derivations match mainnet", () => {
  it("Wormhole Token Bridge ['mint_signer'] is the mint authority of Wormhole WETH", async () => {
    expect([...(await bridgeAuthorityPdas()).entries()]).toEqual([[WORMHOLE_MINT_SIGNER, "Wormhole Token Bridge (Portal)"]]);
    expect((fx.calls[`mintAuthorities:${C.WETH_WORMHOLE}`] as { mintAuthority: string }).mintAuthority).toBe(WORMHOLE_MINT_SIGNER);
  });
  it("Squads v4 ['multisig', ms, 'vault', 0] derives GRASS's mint authority from its multisig", async () => {
    const vaults = await multisigVaults(SQUADS_V4, (await resolve(C.GRASS!)).mint.multisig!);
    expect(vaults[0]).toBe("31rYartQwHeBMjAe2MgGpffGV57fQY3kug4BDN8tLGqQ");
  });
  it("Squads program IDs are the verified ones", () => {
    expect(MULTISIG_PROGRAMS.map((p) => p.programId)).toEqual([SQUADS_V4, "SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu"]);
  });
  it("isOnCurve separates wallets from PDAs", () => {
    expect(isOnCurve("2dCh45Dr1HX4ZBe1izo8fyspp1YAJdRFYEijrM238AD2")).toBe(true); // ATH's authority (a wallet)
    expect(isOnCurve(WORMHOLE_MINT_SIGNER)).toBe(false);
    expect(isOnCurve("CFyeujXVymxgP2YR9kLbPsaCv2rKrtXMWtJ3EbAN2pdc")).toBe(false); // RENDER's
  });
});

describe("authority classification (real tokens)", () => {
  it("BONK: revoked meme -> REVOKED / REVOKED, passes", async () => {
    const a = await resolve(C.BONK!);
    expect([a.mint.class, a.freeze.class, a.label, a.maxWeight]).toEqual(["REVOKED", "REVOKED", "revoked", undefined]);
  });

  it("Wormhole WETH and AIXBT: BRIDGED via Wormhole, freeze revoked, capped at 20%", async () => {
    for (const mint of [C.WETH_WORMHOLE!, C.AIXBT!]) {
      const a = await resolve(mint);
      expect(a.mint).toMatchObject({ class: "BRIDGED", label: "Wormhole Token Bridge (Portal)", address: WORMHOLE_MINT_SIGNER });
      expect(a.freeze.class).toBe("REVOKED");
      expect(a.label).toBe("bridged");
      expect(a.maxWeight).toBe(0.2);
    }
  });

  it("ATH: a single on-curve wallet holds mint and freeze -> SINGLE_WALLET, rejected", async () => {
    const a = await resolve(C.ATH!);
    expect(a.mint).toMatchObject({ class: "SINGLE_WALLET", address: "2dCh45Dr1HX4ZBe1izo8fyspp1YAJdRFYEijrM238AD2" });
    expect(a.freeze.class).toBe("SINGLE_WALLET");
    expect(a.label).toBeNull();
  });

  it("RENDER: authorities are accounts of Render's own circuit_breaker / emission_distributor programs -> UNKNOWN_PROGRAM", async () => {
    const a = await resolve(C.RENDER!);
    expect(a.mint).toMatchObject({ class: "UNKNOWN_PROGRAM", ownerProgram: "circiqFCstNzaFBji1udQ6txgQBrn29pVSYHNJQo3wZ", ownerProgramName: "circuit_breaker" });
    expect(a.freeze).toMatchObject({ class: "UNKNOWN_PROGRAM", ownerProgram: "distZXJ5FYrPhjBhB5P2BQ9B2AsPzJ4TcUSz6hKssP1", ownerProgramName: "emission_distributor" });
    expect(a.label).toBeNull();
  });

  it("GRASS: Squads v4 vault, 2-of-3 voting members (found via tx history, proven by derivation) -> MULTISIG", async () => {
    const a = await resolve(C.GRASS!);
    expect(a.mint).toMatchObject({ class: "MULTISIG", label: "Squads v4", address: "31rYartQwHeBMjAe2MgGpffGV57fQY3kug4BDN8tLGqQ", threshold: { m: 2, n: 3, effectiveM: 2 } });
    expect(a.mint.detail).toMatch(/Squads v4 2-of-3 vault/);
    expect(a.label).toBe("multisig");
    expect(a.maxWeight).toBe(0.2);
  });

  it("VIRTUAL: SPL Token multisig 1-of-2 mint authority -> SINGLE_WALLET (Squads 2-of-3 freeze does not rescue it)", async () => {
    const a = await resolve(C.VIRTUAL!);
    expect(a.mint).toMatchObject({ class: "SINGLE_WALLET", label: "SPL Token multisig", threshold: { m: 1, n: 2, effectiveM: 1 } });
    expect(a.mint.detail).toMatch(/1-of-2 .*one key can sign/);
    expect(a.freeze).toMatchObject({ class: "MULTISIG", label: "Squads v4", threshold: { m: 2, n: 3 } });
    expect(a.label).toBeNull();
  });

  it("CGPT (1-of-2), DEGEN (1-of-1), CAT (1-of-2): SPL Token multisigs one key can sign -> SINGLE_WALLET", async () => {
    for (const [mint, n] of [[C.CGPT!, 2], [C.DEGEN!, 1], [C.CAT!, 2]] as const) {
      const a = await resolve(mint);
      expect(a.mint).toMatchObject({ class: "SINGLE_WALLET", threshold: { m: 1, n } });
      expect(a.mint.detail).toContain(`1-of-${n}`);
      expect(a.label).toBeNull();
    }
  });

  it("RIO: Token-2022 multisig 2-of-2 mint authority -> MULTISIG (margin + 20% cap)", async () => {
    const a = await resolve(C.RIO!);
    expect(a.mint).toMatchObject({ class: "MULTISIG", label: "Token-2022 multisig", threshold: { m: 2, n: 2, effectiveM: 2 } });
    expect(a.mint.detail).toBe("mint multisig: Token-2022 multisig 2-of-2 account H8Mx…w3E1");
    expect(a.label).toBe("multisig");
    expect(a.maxWeight).toBe(0.2);
  });

  it("HONEY: 2-of-3 SPL multisig freeze authority, but a single-wallet mint authority -> rejected", async () => {
    const a = await resolve(C.HONEY!);
    expect(a.freeze).toMatchObject({ class: "MULTISIG", threshold: { m: 2, n: 3 } });
    expect(a.mint.class).toBe("SINGLE_WALLET");
    expect(a.label).toBeNull();
  });

  it("System Program as authority counts as REVOKED", async () => {
    const chain = replayChain();
    expect((await new AuthorityInspector(chain).classify(SYSTEM_PROGRAM)).class).toBe("REVOKED");
    expect(chain.calls).toEqual([]);
  });
});

describe("resolveTokenAuthority sources", () => {
  it("trusts CoinGecko 'no'/'no' without RPC", async () => {
    const chain = replayChain();
    const a = await resolve(C.ATH!, "no", "no", chain);
    expect(a.label).toBe("revoked");
    expect(chain.calls).toEqual([]);
  });
  it("checks the chain when CoinGecko says 'yes' (it may be stale or a bridge)", async () => {
    expect((await resolve(C.WETH_WORMHOLE!, "yes", "no")).label).toBe("bridged");
  });
  it("is UNRESOLVED (rejected) when RPC fails", async () => {
    const broken = { ...replayChain(), mintAuthorities: async () => { throw new Error("HTTP 429"); } };
    const a = await resolve("SomeMint", null, "no", broken);
    expect(a.mint).toMatchObject({ class: "UNRESOLVED" });
    expect(a.mint.detail).toMatch(/HTTP 429/);
    expect(a.freeze.class).toBe("REVOKED");
    expect(a.label).toBeNull();
  });
  it("without RPC, anything but CoinGecko 'no' is UNRESOLVED", async () => {
    const a = await resolveTokenAuthority("M", "yes", "no");
    expect(a.mint.class).toBe("UNRESOLVED");
    expect(a.label).toBeNull();
  });
});

describe("authorities gate and multisig margin", () => {
  const info = fixture<OnchainTokenInfo>("unit/token-info-good.json");
  const pools = fixture<OnchainPools>("unit/pools-good.json");
  const holders = fixture<OnchainTopHolders>("unit/holders-good.json");
  const gate = async (mint: string) => onchainChecks(info, pools, holders, NOW, await resolve(mint)).checks.find((c) => c.id === "authorities")!;

  it("passes BRIDGED with a label naming the bridge", async () => {
    const c = await gate(C.AIXBT!);
    expect(c.status).toBe("pass");
    expect(c.value).toMatch(/^BRIDGED: mint bridged: Wormhole Token Bridge/);
  });
  it("fails SINGLE_WALLET with the wallet in the reason", async () => {
    const c = await gate(C.ATH!);
    expect(c.status).toBe("fail");
    expect(c.reason).toMatch(/^SINGLE_WALLET: mint single wallet 2dCh45/);
  });
  it("fails UNKNOWN_PROGRAM and records the owner program", async () => {
    expect((await gate(C.RENDER!)).reason).toMatch(/UNKNOWN_PROGRAM: .*circiqFCstNzaFBji1udQ6txgQBrn29pVSYHNJQo3wZ \(Anchor IDL: circuit_breaker\)/);
  });
  it("shows m-of-n in the reason for a 1-of-n SPL multisig", async () => {
    expect((await gate(C.CGPT!)).reason).toMatch(/^SINGLE_WALLET: mint SPL Token multisig 1-of-2 account 2NHA…f3oq: one key can sign/);
  });

  it("MULTISIG passes only when every gate clears its threshold by the margin", async () => {
    const authority = await resolve(C.GRASS!);
    const token = { coinId: "grass", mint: C.GRASS!, market: market({ id: "grass" }) };
    const unreported = { data: { ...info.data, attributes: { ...info.data.attributes, mint_authority: null, freeze_authority: null } } };
    const src = {
      tokenInfo: async () => unreported,
      tokenPools: async () => pools,
      topHolders: async () => holders,
    } as unknown as Parameters<typeof runSafety>[0];
    const inspector = new AuthorityInspector(replayChain());
    const [comfortable] = await runSafety(src, [token], { exclusionIds: new Set(), authority: inspector, now: NOW });
    expect(comfortable!.metrics.authority!.label).toBe("multisig");
    expect(marginShortfalls(comfortable!.metrics)).toEqual([]);
    expect(comfortable!.passed).toBe(true);

    // Same token, 24h volume just above the $100k gate but under the 1.5x margin ($150k).
    const thin = { ...token, market: market({ id: "grass", total_volume: 120_000 }) };
    const [r] = await runSafety(src, [thin], { exclusionIds: new Set(), authority: inspector, now: NOW });
    expect(r!.checks.find((c) => c.id === "volume_24h")!.status).toBe("pass");
    expect(r!.passed).toBe(false);
    expect(r!.checks.find((c) => c.id === "authorities")!.reason).toMatch(/1\.5x margin: 24h volume \$120\.0k < \$150\.0k/);
    expect(authority.label).toBe("multisig");
  });

  it("margin is not applied to revoked or bridged tokens", () => {
    const r = { token: {} as never, passed: true, checks: [{ id: "authorities", name: "a", status: "pass" as const }], metrics: { authority: { label: "bridged" as const } as never, volume24hUsd: 1 } };
    applyMultisigMargin(r);
    expect(r.passed).toBe(true);
  });

  it("weight caps for bridged and multisig come from config", () => {
    expect(config.authority.maxWeightBridged).toBe(0.2);
    expect(config.authority.maxWeightMultisig).toBe(0.2);
  });
});

describe("multisig layouts", async () => {
  const { effectiveThreshold, parseSplMultisig, parseSquadsV4, SPL_MULTISIG_LEN } = await import("../src/engine/multisigLayouts.js");
  const { PublicKey } = await import("@solana/web3.js");
  const key = (i: number) => new PublicKey(Uint8Array.from({ length: 32 }, (_, j) => (j === 0 ? i + 1 : 7)));

  it("parses the real RIO Token-2022 multisig (2-of-2)", () => {
    const r = fx.calls["data:H8MxncqTrdKrMpmKUtimFbRHCb5oC4joHvAjj1T6w3E1"] as { data64: string };
    expect(parseSplMultisig(Buffer.from(r.data64, "base64"))).toMatchObject({
      m: 2, n: 2, effectiveM: 2, signers: ["34zJMv5MUtvuvjgtYt4VQN2wspxhisJQByYZDw4WP98A", "4KmQZqVoC18ThxPB4LgZUzmwMC1EzNdVtRDWdBbey7vZ"],
    });
  });

  it("a key listed at two positions counts twice (token program matches signers per position)", () => {
    const k = [key(0), key(0), key(1)];
    const buf = new Uint8Array(SPL_MULTISIG_LEN);
    buf.set([2, 3, 1]);
    k.forEach((pk, i) => buf.set(pk.toBytes(), 3 + 32 * i));
    expect(parseSplMultisig(buf)).toMatchObject({ m: 2, n: 3, effectiveM: 1 });
    expect(effectiveThreshold(3, ["a", "a", "b", "c"])).toBe(2);
    expect(effectiveThreshold(2, ["a", "b", "c"])).toBe(2);
  });

  it("rejects bytes that are not an initialized multisig", () => {
    expect(parseSplMultisig(new Uint8Array(SPL_MULTISIG_LEN))).toBeNull();
    expect(parseSplMultisig(new Uint8Array(165))).toBeNull();
    expect(parseSquadsV4(new Uint8Array(400))).toBeNull(); // wrong Anchor discriminator
  });
});
