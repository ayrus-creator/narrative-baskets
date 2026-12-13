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

  it("marks a category eligible at 4+ Solana tokens", () => {
    const mints = buildSolanaMintMap(list);
    const three = ["alpha", "beta", "epsilon", "gamma"].map((id) => market({ id }));
    expect(buildCategoryUniverse(cat, three, mints).eligible).toBe(false);
    const four = ["alpha", "beta", "epsilon", "zeta"].map((id) => market({ id }));
    const u = buildCategoryUniverse(cat, four, mints);
    expect(u.eligible).toBe(true);
    expect(u.solanaTokens).toHaveLength(4);
  });
});
