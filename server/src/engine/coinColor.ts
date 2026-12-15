import { inflateSync } from "node:zlib";
import { TtlCache } from "../lib/cache.js";

/**
 * A coin's own colour, picked from its CoinGecko logo, so the app can tint its chrome coin (GET /coin-color).
 * PNG logos are decoded here with node:zlib (no image library); other formats give null and the app keeps the
 * plain chrome (or its own colour for well-known coins).
 */

export interface Rgba {
  width: number;
  height: number;
  /** 4 bytes per pixel, row by row. */
  data: Uint8Array;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Decodes an 8-bit, non-interlaced PNG (grey, RGB, palette, grey+alpha, RGBA) to RGBA; null for anything else. */
export function decodePng(buf: Uint8Array): Rgba | null {
  if (buf.length < 33 || PNG_SIG.some((b, i) => buf[i] !== b)) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let p = 8; p + 8 <= buf.length; ) {
    const len = view.getUint32(p);
    const name = String.fromCharCode(buf[p + 4]!, buf[p + 5]!, buf[p + 6]!, buf[p + 7]!);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (name === "IHDR") {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      depth = body[8]!;
      type = body[9]!;
      interlace = body[12]!;
    } else if (name === "PLTE") palette = body;
    else if (name === "tRNS") trns = body;
    else if (name === "IDAT") idat.push(body);
    else if (name === "IEND") break;
    p += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type as 0 | 2 | 3 | 4 | 6];
  if (!channels || depth !== 8 || interlace !== 0 || width <= 0 || height <= 0 || width * height > 4_000_000) return null;
  if (type === 3 && !palette) return null;
  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  const out = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  const line = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      let v = src[i]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = v & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;
      if (type === 6) out.set(line.subarray(s, s + 4), o);
      else if (type === 2) {
        out[o] = line[s]!;
        out[o + 1] = line[s + 1]!;
        out[o + 2] = line[s + 2]!;
        out[o + 3] = 255;
      } else if (type === 0 || type === 4) {
        out[o] = out[o + 1] = out[o + 2] = line[s]!;
        out[o + 3] = type === 4 ? line[s + 1]! : 255;
      } else {
        const k = line[s]!;
        out[o] = palette![k * 3] ?? 0;
        out[o + 1] = palette![k * 3 + 1] ?? 0;
        out[o + 2] = palette![k * 3 + 2] ?? 0;
        out[o + 3] = trns && k < trns.length ? trns[k]! : 255;
      }
    }
    prev = Uint8Array.from(line);
  }
  return { width, height, data: out };
}

/** RGB 0-255 to hue 0-360, saturation and value 0-1. */
function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max === 0 ? 0 : d / max, max / 255];
}

const HUE_BINS = 24;

/**
 * The logo's dominant vivid colour as "#rrggbb": opaque, saturated, not too dark pixels, grouped by hue and
 * weighted by how vivid they are; the average colour of the winning hue. Null when the logo is mostly white,
 * black or grey (those coins keep the plain chrome).
 */
export function dominantColor(img: Rgba): string | null {
  const { width, height, data } = img;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4096)));
  const bins = Array.from({ length: HUE_BINS }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let seen = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const o = (y * width + x) * 4;
      if (data[o + 3]! < 128) continue;
      seen++;
      const r = data[o]!;
      const g = data[o + 1]!;
      const b = data[o + 2]!;
      const [h, s, v] = hsv(r, g, b);
      if (s < 0.25 || v < 0.22) continue;
      const w = s * v;
      const bin = bins[Math.floor(h / (360 / HUE_BINS)) % HUE_BINS]!;
      bin.w += w;
      bin.r += r * w;
      bin.g += g * w;
      bin.b += b * w;
    }
  }
  let best = bins[0]!;
  let total = 0;
  for (const bin of bins) {
    total += bin.w;
    if (bin.w > best.w) best = bin;
  }
  // Too little colour in the logo to call it: plain chrome.
  if (seen === 0 || best.w === 0 || total / seen < 0.04) return null;
  const hex = (v: number) => Math.round(v / best.w).toString(16).padStart(2, "0");
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}

/** Only CoinGecko's image hosts, over https. */
export function isCoinImageUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && /^(coin-images|assets)\.coingecko\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}

const MAX_BYTES = 1_500_000;
const TTL_SEC = 30 * 86_400;

/** Logo colours, cached 30 days per image URL (a logo's colour doesn't change). */
export class CoinColorService {
  constructor(
    private readonly cache: TtlCache = new TtlCache(null),
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  color(image: string): Promise<string | null> {
    return this.cache.wrap(`coin-color:${image}`, TTL_SEC, async () => {
      const res = await this.fetcher(image, { headers: { accept: "image/png,image/*" } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for the logo`);
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) return null;
      const img = decodePng(buf);
      return img ? dominantColor(img) : null;
    });
  }
}
