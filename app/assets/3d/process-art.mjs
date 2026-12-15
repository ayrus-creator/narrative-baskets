// Turns a source render (an object on black, sparkle watermark bottom-right) into app assets: watermark painted
// out, black -> transparent luminance matte (holes filled), un-premultiplied edges, trimmed (square for the coin),
// PNG + WebP at 1x/2x/3x. Needs `sharp` (not an app dependency):
//   npm i --prefix /tmp/sharp sharp
//   NODE_PATH=/tmp/sharp/node_modules node process-art.mjs coin.png coin coin 128 square
//   NODE_PATH=/tmp/sharp/node_modules node process-art.mjs basket.png basket basket 240
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import path from 'node:path'
const sharp = createRequire(import.meta.url)('sharp')

const here = path.dirname(new URL(import.meta.url).pathname)
const [src, dir, name, base = '128', shape = 'fit'] = process.argv.slice(2)
const outDir = path.join(here, dir)
const BASE = Number(base) // 1x width in dp
const LO = 10 // max channel at or below this = pure background
const HI = 46 // at or above this = opaque

const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const { width: W, height: H } = info
const px = (x, y) => (y * W + x) * 3

// 1. Paint out the sparkle watermark (bottom-right corner, clear of the coin).
for (let y = Math.round(H * 0.83); y < H; y++)
  for (let x = Math.round(W * 0.83); x < W; x++) data.fill(0, px(x, y), px(x, y) + 3)

// 2. Background = dark pixels connected to the border (flood fill); everything else stays opaque.
const lum = new Uint8Array(W * H)
for (let i = 0; i < W * H; i++) lum[i] = Math.max(data[i * 3], data[i * 3 + 1], data[i * 3 + 2])
const bg = new Uint8Array(W * H)
const stack = []
const seed = (i) => {
  if (!bg[i] && lum[i] < HI) {
    bg[i] = 1
    stack.push(i)
  }
}
for (let x = 0; x < W; x++) (seed(x), seed((H - 1) * W + x))
for (let y = 0; y < H; y++) (seed(y * W), seed(y * W + W - 1))
while (stack.length) {
  const i = stack.pop()
  const x = i % W
  if (x > 0) seed(i - 1)
  if (x < W - 1) seed(i + 1)
  if (i >= W) seed(i - W)
  if (i < W * (H - 1)) seed(i + W)
}

// 3. Alpha: a luminance ramp on the background region, 1 inside the coin. Un-premultiply from black.
const out = Buffer.alloc(W * H * 4)
let minX = W,
  minY = H,
  maxX = 0,
  maxY = 0
for (let i = 0; i < W * H; i++) {
  const a = bg[i] ? Math.min(1, Math.max(0, (lum[i] - LO) / (HI - LO))) : 1
  for (let c = 0; c < 3; c++) out[i * 4 + c] = a > 0 ? Math.min(255, Math.round(data[i * 3 + c] / a)) : 0
  out[i * 4 + 3] = Math.round(a * 255)
  if (a > 0.04) {
    const x = i % W,
      y = (i / W) | 0
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
}

// 4. Trim around the object with a small margin (a square around its centre for `square`).
const M = 4
const bw = maxX - minX + M * 2
const bh = maxY - minY + M * 2
const side = Math.max(bw, bh)
const cropW = shape === 'square' ? side : bw
const cropH = shape === 'square' ? side : bh
const left = Math.round((minX + maxX) / 2 - cropW / 2)
const top = Math.round((minY + maxY) / 2 - cropH / 2)
// (sharp runs extract before extend in one pipeline, so pad first, then crop.)
const pad = Math.max(cropW, cropH)
const padded = await sharp(out, { raw: { width: W, height: H, channels: 4 } })
  .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer()
const trimmed = await sharp(padded)
  .extract({ left: left + pad, top: top + pad, width: cropW, height: cropH })
  .png()
  .toBuffer()
const outH = Math.round((BASE * cropH) / cropW)
console.log(
  JSON.stringify({
    source: [W, H],
    bbox: [minX, minY, maxX, maxY],
    crop: { left, top, cropW, cropH },
    size1x: [BASE, outH],
  }),
)

for (const [suffix, scale] of [
  ['', 1],
  ['@2x', 2],
  ['@3x', 3],
]) {
  const img = sharp(trimmed).resize(BASE * scale, outH * scale, { kernel: 'lanczos3' })
  await img
    .clone()
    .png({ compressionLevel: 9, palette: false, effort: 10 })
    .toFile(path.join(outDir, `${name}${suffix}.png`))
  await img
    .clone()
    .webp({ quality: 88, alphaQuality: 95, effort: 6 })
    .toFile(path.join(outDir, `${name}${suffix}.webp`))
}
