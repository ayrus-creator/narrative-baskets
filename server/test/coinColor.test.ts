import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { CoinColorService, decodePng, dominantColor, isCoinImageUrl } from "../src/engine/coinColor.js";
import type { SnapshotService } from "../src/snapshot.js";
import { fixtureDeps } from "./fixtureSource.js";

/** A minimal RGBA PNG (filter 0 on every row; CRCs are not checked by the decoder). */
function png(width: number, height: number, px: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) Buffer.from(px(x, y)).copy(raw, y * (width * 4 + 1) + 1 + x * 4);
  const chunk = (name: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    return Buffer.concat([len, Buffer.from(name, "ascii"), body, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

// An orange coin on a white disc with a transparent outside (like a CoinGecko logo).
const ORANGE = png(32, 32, (x, y) => {
  const d = Math.hypot(x - 16, y - 16);
  if (d > 15) return [0, 0, 0, 0];
  return d < 10 ? [247, 147, 26, 255] : [255, 255, 255, 255];
});
const GREY = png(16, 16, () => [128, 128, 128, 255]);

describe("coin colour from the logo", () => {
  it("decodes an RGBA PNG", () => {
    const img = decodePng(ORANGE)!;
    expect([img.width, img.height]).toEqual([32, 32]);
    expect(Array.from(img.data.subarray((16 * 32 + 16) * 4, (16 * 32 + 16) * 4 + 4))).toEqual([247, 147, 26, 255]);
    expect(decodePng(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("picks the vivid colour, ignoring white, grey and transparent pixels", () => {
    expect(dominantColor(decodePng(ORANGE)!)).toBe("#f7931a");
    expect(dominantColor(decodePng(GREY)!)).toBeNull();
  });

  it("only reads CoinGecko logo URLs", () => {
    expect(isCoinImageUrl("https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png")).toBe(true);
    expect(isCoinImageUrl("http://coin-images.coingecko.com/x.png")).toBe(false);
    expect(isCoinImageUrl("https://evil.example/x.png")).toBe(false);
  });

  it("caches each logo's colour", async () => {
    let calls = 0;
    const f = (async () => (calls++, new Response(Buffer.from(ORANGE)))) as unknown as typeof fetch;
    const s = new CoinColorService(undefined, f);
    expect(await s.color("https://coin-images.coingecko.com/a.png")).toBe("#f7931a");
    await s.color("https://coin-images.coingecko.com/a.png");
    expect(calls).toBe(1);
  });

  it("GET /coin-color validates the URL and answers with the colour", async () => {
    const d = fixtureDeps("solana-meme-coins");
    const f = (async () => new Response(Buffer.from(ORANGE))) as unknown as typeof fetch;
    const app = createApp({ ...d, colors: new CoinColorService(undefined, f) }, { current: null } as unknown as SnapshotService);
    expect((await app.request("/coin-color?image=https://evil.example/x.png")).status).toBe(400);
    const r = await app.request(`/coin-color?image=${encodeURIComponent("https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png")}`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ color: "#f7931a" });
    expect(r.headers.get("cache-control")).toMatch(/immutable/);
  });
});
