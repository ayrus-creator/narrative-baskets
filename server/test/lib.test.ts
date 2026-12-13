import { describe, expect, it } from "vitest";
import { TtlCache } from "../src/lib/cache.js";
import { parseDotenv } from "../src/lib/env.js";

describe("TtlCache", () => {
  it("expires entries after the TTL and shares in-flight loads", async () => {
    let t = 0;
    const cache = new TtlCache(null, () => t);
    let loads = 0;
    const load = async () => ++loads;
    const [a, b] = await Promise.all([cache.wrap("k", 10, load), cache.wrap("k", 10, load)]);
    expect([a, b, loads]).toEqual([1, 1, 1]);
    t = 9_000;
    expect(await cache.wrap("k", 10, load)).toBe(1);
    t = 10_001;
    expect(await cache.wrap("k", 10, load)).toBe(2);
  });
});

describe("parseDotenv", () => {
  it("handles export, quotes and comments", () => {
    expect(parseDotenv('# c\nexport A="x y"\nB=z # note\nC=\'q\'\nbad line')).toEqual({ A: "x y", B: "z", C: "q" });
  });
});
