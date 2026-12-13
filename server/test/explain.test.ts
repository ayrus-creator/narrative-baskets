import { beforeAll, describe, expect, it } from "vitest";
import { type BasketResult, buildBasket } from "../src/engine/basket.js";
import type { AuthorityInfo } from "../src/engine/authority.js";
import { plainFailure, plainReasons } from "../src/engine/explain.js";
import { tokenAuthority } from "../src/engine/safety.js";
import { fixtureDeps } from "./fixtureSource.js";

const d = fixtureDeps("solana-meme-coins");
let b: BasketResult;
beforeAll(async () => {
  b = await buildBasket(d.src, d.jup, "solana-meme-coins", d.fx.basketUsd, Date.parse(d.fx.recordedAt), d.rpc);
});

describe("plain-English reasons (recorded basket)", () => {
  it("gives every included token one sentence per check, exit cost included", () => {
    for (const t of b.tokens) {
      expect(t.plain).toHaveLength(t.checks.length);
      expect(t.plain).toContain("Nobody can create new coins or freeze wallets (revoked).");
      expect(t.plain[t.plain.length - 1]).toMatch(/^Selling your share now costs (less than 0\.01%|[\d.]+%)\.$/);
      expect(t.plain.some((p) => /^Top 10 holders own \d+% \(under 50%\)\.$/.test(p))).toBe(true);
    }
  });

  it("explains rejected tokens too, including the stage", () => {
    const by = Object.fromEntries(b.rejected.map((r) => [r.symbol, r]));
    expect(by["BONK"]!.plain).toContain("Its biggest trading pool holds only $183k (minimum $250k).");
    expect(by["MELANIA"]!.plain).toContain("Top 10 holders own 80% (50% or more).");
    expect(by["TRUMP"]!.plain.some((p) => p.startsWith("Many coins are still locked"))).toBe(true);
    expect(by["TRUMP"]!.plain).toContain("Holder spread: not checked, because it already failed a basic check.");
    expect(by["AURA"]!.plain.at(-1)).toBe("Passed every check, but other coins in this theme scored higher on quality.");
    for (const r of b.rejected) expect(r.plain.length).toBeGreaterThanOrEqual(r.checks.length);
  });
});

describe("authority sentences", () => {
  const info = (x: Partial<AuthorityInfo>): AuthorityInfo => ({ class: "REVOKED", address: null, source: "rpc", detail: "", ...x });
  const say = (mint: AuthorityInfo, freeze: AuthorityInfo, status: "pass" | "fail") =>
    plainReasons([{ id: "authorities", name: "a", status }], { authority: tokenAuthority(mint, freeze) })[0];

  it("bridged", () => {
    expect(say(info({ class: "BRIDGED", label: "Wormhole Token Bridge (Portal)" }), info({}), "pass")).toBe(
      "Only the Wormhole Token Bridge (Portal) can create coins, when they are bridged in; nobody can freeze your coins (revoked). Its weight is capped at 20%.",
    );
  });
  it("multisig with m-of-n", () => {
    expect(say(info({ class: "MULTISIG", label: "Squads v4", threshold: { m: 2, n: 3, effectiveM: 2 } }), info({}), "pass")).toMatch(
      /^2 of 3 signers of a Squads v4 must agree to create new coins; nobody can freeze your coins \(revoked\)\./,
    );
  });
  it("single wallet and unverified program", () => {
    expect(say(info({ class: "SINGLE_WALLET", label: "SPL Token multisig", threshold: { m: 1, n: 2, effectiveM: 1 } }), info({}), "fail")).toBe(
      "One key can create new coins (SPL Token multisig 1-of-2); nobody can freeze your coins (revoked).",
    );
    expect(say(info({ class: "UNKNOWN_PROGRAM", ownerProgramName: "circuit_breaker" }), info({ class: "UNKNOWN_PROGRAM", ownerProgramName: "emission_distributor" }), "fail")).toBe(
      "A program we can't verify can create new coins (circuit_breaker); a program we can't verify can freeze your coins (emission_distributor).",
    );
  });
});

describe("plain failure summaries", () => {
  it("agrees in number", () => {
    expect(plainFailure("volume_24h", 12)).toBe("12 coins trade too little each day.");
    expect(plainFailure("holders", 1)).toBe("1 coin is owned mostly by its top 10 holders.");
    expect(plainFailure("something_new", 2)).toBe('2 coins failed "something_new".');
  });
});
