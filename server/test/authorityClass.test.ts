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

  it("RENDER: both authorities are PDAs owned by unverified programs -> UNKNOWN_PROGRAM with owner recorded", async () => {
    const a = await resolve(C.RENDER!);
    expect(a.mint).toMatchObject({ class: "UNKNOWN_PROGRAM", ownerProgram: "circiqFCstNzaFBji1udQ6txgQBrn29pVSYHNJQo3wZ" });
    expect(a.freeze).toMatchObject({ class: "UNKNOWN_PROGRAM", ownerProgram: "distZXJ5FYrPhjBhB5P2BQ9B2AsPzJ4TcUSz6hKssP1" });
    expect(a.label).toBeNull();
  });

  it("GRASS: mint authority is a Squads v4 vault (found via tx history, proven by derivation) -> MULTISIG", async () => {
    const a = await resolve(C.GRASS!);
    expect(a.mint).toMatchObject({ class: "MULTISIG", label: "Squads v4", address: "31rYartQwHeBMjAe2MgGpffGV57fQY3kug4BDN8tLGqQ" });
    expect(a.label).toBe("multisig");
    expect(a.maxWeight).toBe(0.2);
  });

  it("VIRTUAL: Squads freeze authority does not rescue an SPL-Token-owned mint authority", async () => {
    const a = await resolve(C.VIRTUAL!);
    expect(a.mint).toMatchObject({ class: "UNKNOWN_PROGRAM", ownerProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" });
    expect(a.freeze).toMatchObject({ class: "MULTISIG", label: "Squads v4" });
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
    expect((await gate(C.RENDER!)).reason).toMatch(/UNKNOWN_PROGRAM: .*circiqFCstNzaFBji1udQ6txgQBrn29pVSYHNJQo3wZ/);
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
