import { describe, expect, it } from "vitest";
import type { MintAccountSource, OnchainPools, OnchainTokenInfo, OnchainTopHolders } from "../src/clients/types.js";
import { type GetAccountInfoResponse, parseMintAccount } from "../src/clients/solanaRpc.js";
import { type RpcMintLookup, onchainChecks, resolveAuthority, runSafety } from "../src/engine/safety.js";
import { NOW, fixture, market } from "./helpers.js";

const rpcFx = (name: string) => parseMintAccount(fixture<GetAccountInfoResponse>(`rpc/${name}.json`));
const ok = (name: string): RpcMintLookup => ({ ok: true, account: rpcFx(name) });

/** Token info with the given CoinGecko authority values (real fixture, fields overridden). */
function infoWith(mint: string | null, freeze: string | null): OnchainTokenInfo {
  const base = fixture<OnchainTokenInfo>("unit/token-info-good.json");
  return { data: { ...base.data, attributes: { ...base.data.attributes, mint_authority: mint, freeze_authority: freeze } } };
}

describe("parseMintAccount (real Solana RPC responses)", () => {
  it("reads revoked authorities as null (BONK)", () => {
    expect(rpcFx("bonk-revoked")).toMatchObject({ mintAuthority: null, freezeAuthority: null, program: "spl-token", decimals: 5 });
  });
  it("reads active authorities as addresses (WOO, bridged)", () => {
    const a = rpcFx("woo-active")!;
    expect(a.mintAuthority).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    expect(a.freezeAuthority).toBe(a.mintAuthority);
  });
  it("handles Token-2022 mints (HOLO: mint active, freeze revoked)", () => {
    expect(rpcFx("holo-token2022-mint-active")).toMatchObject({
      mintAuthority: "69RX85eQoEsnZvXGmLNjYcWgVkp9r2JjahVm99KbJETU",
      freezeAuthority: null,
      program: "spl-token-2022",
    });
  });
  it("returns null for an account that is not a mint", () => {
    expect(rpcFx("wallet-not-a-mint")).toBeNull();
  });
});

describe("resolveAuthority", () => {
  it("trusts CoinGecko 'no' as revoked and 'yes' as active without RPC", () => {
    expect(resolveAuthority("mint", "no", undefined)).toMatchObject({ state: "revoked", source: "coingecko" });
    expect(resolveAuthority("mint", "yes", undefined)).toMatchObject({ state: "active", source: "coingecko" });
  });
  it("uses RPC when CoinGecko is null: revoked", () => {
    expect(resolveAuthority("freeze", null, ok("bonk-revoked"))).toMatchObject({ state: "revoked", source: "rpc" });
  });
  it("uses RPC when CoinGecko is null: active", () => {
    const r = resolveAuthority("mint", null, ok("woo-active"));
    expect(r).toMatchObject({ state: "active", source: "rpc" });
    expect(r.detail).toMatch(/^active \(RPC: \w+\)$/);
  });
  it("is unknown only when both sources fail", () => {
    expect(resolveAuthority("mint", null, { ok: false, error: "HTTP 429" })).toMatchObject({ state: "unknown", source: "none" });
    expect(resolveAuthority("mint", null, { ok: false, error: "HTTP 429" }).detail).toBe("unknown (CoinGecko: not reported; RPC: HTTP 429)");
    expect(resolveAuthority("mint", null, ok("wallet-not-a-mint")).state).toBe("unknown");
    expect(resolveAuthority("mint", undefined, undefined).state).toBe("unknown");
  });
});

describe("authorities gate", () => {
  const pools = fixture<OnchainPools>("unit/pools-good.json");
  const holders = fixture<OnchainTopHolders>("unit/holders-good.json");
  const gate = (info: OnchainTokenInfo | null, rpc: RpcMintLookup) => onchainChecks(info, pools, holders, NOW, rpc).checks.find((c) => c.id === "authorities")!;

  it("passes when CoinGecko says revoked", () => {
    expect(gate(infoWith("no", "no"), undefined).status).toBe("pass");
  });
  it("passes when CoinGecko is null and RPC shows revoked", () => {
    const c = gate(infoWith(null, null), ok("bonk-revoked"));
    expect(c.status).toBe("pass");
    expect(c.value).toBe("mint revoked (RPC), freeze revoked (RPC)");
  });
  it("fails as active when RPC shows an authority", () => {
    const c = gate(infoWith(null, null), ok("holo-token2022-mint-active"));
    expect(c.status).toBe("fail");
    expect(c.reason).toBe("mint authority active (RPC: 69RX85eQoEsnZvXGmLNjYcWgVkp9r2JjahVm99KbJETU)");
  });
  it("fails as unknown when CoinGecko is null and RPC fails", () => {
    const c = gate(infoWith(null, "no"), { ok: false, error: "fetch failed" });
    expect(c.status).toBe("fail");
    expect(c.reason).toBe("mint authority unknown (CoinGecko: not reported; RPC: fetch failed)");
  });
  it("falls back to RPC when token info is missing entirely", () => {
    expect(gate(null, ok("bonk-revoked")).status).toBe("pass");
  });
});

describe("runSafety only calls RPC when CoinGecko is ambiguous", () => {
  const mk = (cgMint: string | null) => {
    const calls: string[] = [];
    const src = {
      tokenInfo: async () => infoWith(cgMint, "no"),
      tokenPools: async () => fixture<OnchainPools>("unit/pools-good.json"),
      topHolders: async () => fixture<OnchainTopHolders>("unit/holders-good.json"),
    } as unknown as Parameters<typeof runSafety>[0];
    const rpc: MintAccountSource = {
      mintAuthorities: async (mint) => {
        calls.push(mint);
        return rpcFx("bonk-revoked");
      },
    };
    return { src, rpc, calls };
  };
  const token = { coinId: "alpha", mint: "AlphaMint111111111111111111111111111111111", market: market({ id: "alpha" }) };

  it("skips RPC when CoinGecko answers", async () => {
    const { src, rpc, calls } = mk("no");
    const [r] = await runSafety(src, [token], { exclusionIds: new Set(), rpc, now: NOW });
    expect(calls).toEqual([]);
    expect(r!.passed).toBe(true);
  });
  it("calls RPC when CoinGecko is null", async () => {
    const { src, rpc, calls } = mk(null);
    const [r] = await runSafety(src, [token], { exclusionIds: new Set(), rpc, now: NOW });
    expect(calls).toEqual([token.mint]);
    expect(r!.passed).toBe(true);
    expect(r!.metrics.authoritySource).toEqual({ mint: "rpc", freeze: "coingecko" });
  });
});
