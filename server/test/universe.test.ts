import { describe, expect, it } from "vitest";
import type { CgCategory, CgCoinListEntry } from "../src/clients/types.js";
import { buildCategoryUniverse, buildSolanaMintMap, solanaTokensOf } from "../src/engine/universe.js";
import { fixture, market } from "./helpers.js";

const list = fixture<CgCoinListEntry[]>("unit/coins-list.json");
const cat: CgCategory = {
  id: "test-cat", name: "Test", market_cap: 1, market_cap_change_24h: 0, content: null,
  top_3_coins_id: [], top_3_coins: [], volume_24h: 1, updated_at: "",
};

describe("universe", () => {
  it("maps only coins with a non-empty Solana mint", () => {
    const m = buildSolanaMintMap(list);
    expect(m.get("alpha")).toBe("AlphaMint111111111111111111111111111111111");
    expect(m.has("gamma")).toBe(false); // ethereum only
    expect(m.has("delta")).toBe(false); // empty string
    expect(m.size).toBe(5);
  });

  it("keeps only Solana tokens from a markets page", () => {
    const mints = buildSolanaMintMap(list);
    const toks = solanaTokensOf([market({ id: "alpha" }), market({ id: "gamma" }), market({ id: "beta" })], mints);
    expect(toks.map((t) => t.coinId)).toEqual(["alpha", "beta"]);
  });

  it("scans a category from 2 Solana tokens (enough for a Forming planet)", () => {
    const mints = buildSolanaMintMap(list);
    const one = ["alpha", "gamma"].map((id) => market({ id }));
    expect(buildCategoryUniverse(cat, one, mints).eligible).toBe(false);
    const two = ["alpha", "beta", "gamma"].map((id) => market({ id }));
    const u = buildCategoryUniverse(cat, two, mints);
    expect(u.eligible).toBe(true);
    expect(u.solanaTokens).toHaveLength(2);
  });

  it("does not count Solana tokens with no market cap toward eligibility", () => {
    const mints = buildSolanaMintMap(list);
    const ms = ["alpha", "beta"].map((id) => market({ id, market_cap: id === "beta" ? 0 : 1e6 }));
    expect(buildCategoryUniverse(cat, ms, mints).eligible).toBe(false);
  });
});
