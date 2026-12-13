import { describe, expect, it } from "vitest";
import type { JupiterQuote, QuoteSource } from "../src/clients/types.js";
import { exitTest, usdToRawAmount } from "../src/engine/exitTest.js";
import { fixture } from "./helpers.js";

const base = fixture<JupiterQuote>("unit/jupiter-quote.json");

function fakeJup(impactFor: (amount: bigint) => string, fail = false): QuoteSource & { calls: bigint[] } {
  const calls: bigint[] = [];
  return {
    calls,
    async quote(_in, _out, amount) {
      calls.push(amount);
      if (fail) throw new Error("HTTP 400: NO_ROUTES_FOUND");
      // Echo back a proportional USDC amount at $0.208/token, 6 decimals both sides.
      const out = (amount * 208n) / 1000n;
      return { ...base, inAmount: amount.toString(), outAmount: out.toString(), priceImpactPct: impactFor(amount) };
    },
  };
}

describe("exit test", () => {
  it("converts USD to raw units with decimals", () => {
    expect(usdToRawAmount(100, 0.25, 6)).toBe(400_000_000n);
    expect(usdToRawAmount(100, 0, 6)).toBe(0n);
  });

  it("passes under 1% impact and stores a 10x stress quote", async () => {
    const jup = fakeJup((a) => (a >= 500_000_000n ? "0.035" : "0.0006"));
    const r = await exitTest(jup, "MINT", 20.8, 0.208, 6, true);
    expect(r.passed).toBe(true);
    expect(r.quote.priceImpact).toBeCloseTo(0.0006);
    expect(r.quote.usdOut).toBeCloseTo(20.8, 1);
    expect(r.quote.route).toEqual(["Meteora DLMM", "BisonFi"]);
    expect(jup.calls[1]).toBe(jup.calls[0]! * 10n);
    expect(r.stress!.priceImpact).toBeCloseTo(0.035);
  });

  it("rejects above 1% impact with a reason", async () => {
    const r = await exitTest(fakeJup(() => "0.0123"), "MINT", 20, 0.2, 6, false);
    expect(r.passed).toBe(false);
    expect(r.reason).toBe("exit price impact 1.23% > 1%");
  });

  it("rejects when Jupiter has no route", async () => {
    const r = await exitTest(fakeJup(() => "0", true), "MINT", 20, 0.2, 6, false);
    expect(r.passed).toBe(false);
    expect(r.reason).toMatch(/no Jupiter route/);
  });
});
