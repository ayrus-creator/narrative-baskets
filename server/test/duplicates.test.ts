import { describe, expect, it } from "vitest";
import type { HeatResult } from "../src/engine/heat.js";
import { type NarrativeSummary, markDuplicates } from "../src/engine/narratives.js";
import { type ProvisionalBasket, basketOverlap } from "../src/engine/selection.js";

const basket = (w: Record<string, number>): ProvisionalBasket => ({
  tokens: Object.entries(w).map(([coinId, weight]) => ({ coinId, symbol: coinId.toUpperCase(), weight })),
  unallocatedWeight: 0,
});
const theme = (id: string, solanaTokenCount: number, b: ProvisionalBasket | null, score = 0.2): NarrativeSummary =>
  ({ id, name: id, flag: "basketable", solanaTokenCount, heat: { score } as HeatResult, basket: b }) as NarrativeSummary;

describe("basket overlap", () => {
  it("sums the smaller weight of each shared token", () => {
    const a = basket({ wif: 0.3, bome: 0.3, troll: 0.4 });
    const b = basket({ wif: 0.2, bome: 0.5, neet: 0.3 });
    expect(basketOverlap(a, b)).toBeCloseTo(0.2 + 0.3);
    expect(basketOverlap(b, a)).toBeCloseTo(basketOverlap(a, b));
    expect(basketOverlap(a, basket({ x: 1 }))).toBe(0);
  });
});

describe("markDuplicates", () => {
  // Shapes from the live run: meme-token (99 Solana tokens) and solana-meme-coins (250) share 5 of 6 tokens.
  const meme = theme("meme-token", 99, basket({ wif: 0.207, spx: 0.189, troll: 0.163, bome: 0.161, neet: 0.141, fartcoin: 0.139 }));
  const solMeme = theme("solana-meme-coins", 250, basket({ fwog: 0.214, wif: 0.201, troll: 0.158, bome: 0.156, neet: 0.137, fartcoin: 0.135 }));
  const dog = theme("dog-themed-coins", 83, basket({ wif: 0.3, bert: 0.3, chillguy: 0.294, si: 0.106 }));

  it("keeps the theme with fewer Solana tokens and marks the other duplicate_of it", () => {
    const out = markDuplicates([solMeme, meme, dog].map((t) => ({ ...t })));
    const by = Object.fromEntries(out.map((t) => [t.id, t]));
    expect(by["meme-token"]!.duplicate_of).toBeUndefined();
    expect(by["solana-meme-coins"]!.duplicate_of).toBe("meme-token");
    expect(by["solana-meme-coins"]!.sharedWeight).toBeCloseTo(0.201 + 0.158 + 0.156 + 0.137 + 0.135);
    expect(by["dog-themed-coins"]!.duplicate_of).toBeUndefined(); // shares only WIF (~21%)
  });

  it("does not chain: a theme is only compared with kept themes", () => {
    const a = theme("a", 10, basket({ x: 0.5, y: 0.5 }));
    const b = theme("b", 20, basket({ x: 0.5, z: 0.5 })); // 50% with a -> duplicate of a
    const c = theme("c", 30, basket({ z: 0.6, w: 0.4 })); // 50% with b, but b is not kept
    const out = markDuplicates([a, b, c]);
    expect(out.map((t) => t.duplicate_of ?? null)).toEqual([null, "a", null]);
  });

  it("uses the threshold inclusively and ignores themes without a basket", () => {
    const a = theme("a", 10, basket({ x: 0.5, y: 0.5 }));
    const b = theme("b", 20, basket({ x: 0.49, z: 0.51 }));
    const none = theme("n", 5, null);
    expect(markDuplicates([a, b, none]).map((t) => t.duplicate_of ?? null)).toEqual([null, null, null]);
  });
});
