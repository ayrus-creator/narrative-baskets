#!/usr/bin/env node
/**
 * Draws Orbit's launch art with Skia (canvaskit-wasm, the same engine the app draws with):
 *  - assets/images/splash-icon.png: "ORBIT" in Space Grotesk Bold, exactly as the intro's first frame draws it
 *    (same colour, glow, spacing, baseline and size, from lib/intro.ts), on a transparent 288 dp square at 4x.
 *    app.json shows it at imageWidth 288 on space black, so the word lands where the intro's word does;
 *  - the app icon, the Android adaptive icon (foreground, background, monochrome) and the favicon: a crimson
 *    planet with a ring of small chrome coins.
 * Run: npm run brand:art (node 23.6+: lib/intro.ts is imported as TypeScript).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  INTRO_WORD,
  LETTER_BASELINE,
  LETTER_COLOR,
  LETTER_GLOW,
  LETTER_GLOW_ALPHA,
  LETTER_GLOW_COLOR,
  LETTER_PITCH,
  SPLASH_CANVAS_DP,
  SPLASH_LETTER_DP,
  SPLASH_PX_PER_DP,
} from '../lib/intro.ts'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = (f) => join(root, 'assets/images', f)
const CanvasKitInit = require('canvaskit-wasm')
const ckDir = dirname(require.resolve('canvaskit-wasm/bin/canvaskit.wasm'))
const CK = await CanvasKitInit({ locateFile: (f) => join(ckDir, f) })

const SPACE = ['#010001', '#06020A', '#12040F']
const CRIMSON = { hi: '#FF6B81', a: '#DE2B50', b: '#D10216', deep: '#3E0007' }
/** Android 12+ masks the splash icon to a circle this wide (dp). */
const SPLASH_MASK_DP = 192

const color = (hex, alpha = 1) => {
  const c = CK.parseColorString(hex)
  c[3] = alpha
  return c
}
const paint = (hex, alpha = 1) => {
  const p = new CK.Paint()
  p.setAntiAlias(true)
  p.setColor(color(hex, alpha))
  return p
}
function render(size, draw, file) {
  const surface = CK.MakeSurface(size, size)
  if (!surface) throw new Error('no surface')
  const c = surface.getCanvas()
  c.clear(CK.TRANSPARENT)
  draw(c, size)
  surface.flush()
  const png = surface.makeImageSnapshot().encodeToBytes()
  writeFileSync(out(file), png)
  surface.delete()
  console.log(`wrote assets/images/${file} (${size}×${size})`)
}

// ---------- Splash: the word, as the intro's first frame draws it. ----------
const fontData = readFileSync(
  join(root, 'node_modules/@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
)
const mgr = CK.FontMgr.FromData(fontData.buffer.slice(fontData.byteOffset, fontData.byteOffset + fontData.length))
const typeface = mgr.matchFamilyStyle(mgr.getFamilyName(0), { weight: CK.FontWeight.Bold })
const textWidth = (font, s) => {
  const ids = font.getGlyphIDs(s)
  return font.getGlyphWidths(ids).reduce((a, b) => a + b, 0)
}

{
  const px = SPLASH_PX_PER_DP
  const size = SPLASH_CANVAS_DP * px
  const L = SPLASH_LETTER_DP * px
  const font = new CK.Font(typeface, L)
  // The word's corner (dp from the centre: last letter's outer edge, cap height) plus its glow must sit inside the
  // mask circle, or Android 12+ crops it.
  const half = (INTRO_WORD.length - 1) / 2
  const edgeX = half * LETTER_PITCH * SPLASH_LETTER_DP + textWidth(font, INTRO_WORD.at(-1)) / px / 2
  const capY = SPLASH_LETTER_DP * 0.72
  const reach = Math.hypot(edgeX, capY) + 1.5 * LETTER_GLOW * SPLASH_LETTER_DP
  console.log(`splash word reaches ${reach.toFixed(1)} dp from the centre (mask radius ${SPLASH_MASK_DP / 2})`)
  if (reach > SPLASH_MASK_DP / 2) throw new Error('the splash word would be cropped by the Android 12+ mask')
  render(
    size,
    (c) => {
      const glow = paint(LETTER_GLOW_COLOR, LETTER_GLOW_ALPHA)
      glow.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, LETTER_GLOW * L, true))
      const crisp = paint(LETTER_COLOR)
      for (let j = 0; j < INTRO_WORD.length; j++) {
        const ch = INTRO_WORD[j]
        const lx = size / 2 + (j - half) * L * LETTER_PITCH
        const x = lx - textWidth(font, ch) / 2
        const y = size / 2 + L * LETTER_BASELINE
        c.drawText(ch, x, y, glow, font)
        c.drawText(ch, x, y, crisp, font)
      }
    },
    'splash-icon.png',
  )
}

// ---------- The Orbit mark: a crimson planet in a tilted ring of chrome coins. ----------
const COINS = 9
const TILT = -0.32
/** Draws the mark centred at (cx, cy), `s` = its width. `mono`: plain white silhouettes (themed icons). */
function drawMark(c, cx, cy, s, mono = false) {
  const R = s * 0.26
  const rx = s * 0.5
  const ry = s * 0.15
  const coinR = s * 0.052
  const ring = Array.from({ length: COINS }, (_, i) => {
    const a = (i / COINS) * Math.PI * 2 + 0.35
    const depth = Math.sin(a)
    const x0 = rx * Math.cos(a)
    const y0 = ry * depth
    return {
      x: cx + x0 * Math.cos(TILT) - y0 * Math.sin(TILT),
      y: cy + x0 * Math.sin(TILT) + y0 * Math.cos(TILT),
      r: coinR * (0.82 + 0.3 * (depth + 1) * 0.5),
      depth,
    }
  })
  const band = (front) => {
    c.save()
    c.translate(cx, cy)
    c.rotate((TILT * 180) / Math.PI, 0, 0)
    c.clipRect(CK.LTRBRect(-s, front ? 0 : -s, s, front ? s : 0), CK.ClipOp.Intersect, true)
    const p = paint(mono ? '#FFFFFF' : '#FFD6DD', mono ? 1 : front ? 0.35 : 0.18)
    p.setStyle(CK.PaintStyle.Stroke)
    p.setStrokeWidth(s * (mono ? 0.014 : 0.008))
    c.drawOval(CK.LTRBRect(-rx, -ry, rx, ry), p)
    c.restore()
  }
  const coin = (k) => {
    if (mono) {
      const gap = paint('#000000')
      gap.setBlendMode(CK.BlendMode.Clear)
      c.drawCircle(k.x, k.y, k.r * 1.28, gap)
      c.drawCircle(k.x, k.y, k.r, paint('#FFFFFF'))
      return
    }
    const shade = 0.55 + 0.45 * (k.depth + 1) * 0.5
    const face = new CK.Paint()
    face.setAntiAlias(true)
    face.setShader(
      CK.Shader.MakeRadialGradient(
        [k.x - k.r * 0.35, k.y - k.r * 0.4],
        k.r * 1.5,
        [color('#FFFFFF'), color('#C9CDD4'), color('#7A7F88'), color('#3A3D44')],
        [0, 0.3, 0.7, 1],
        CK.TileMode.Clamp,
      ),
    )
    face.setAlphaf(1)
    c.drawCircle(k.x, k.y, k.r, face)
    const rim = paint('#2A2C31', 0.9)
    rim.setStyle(CK.PaintStyle.Stroke)
    rim.setStrokeWidth(k.r * 0.16)
    c.drawCircle(k.x, k.y, k.r * 0.86, rim)
    // Darker behind the planet, brighter in front (as in the app's ring).
    c.drawCircle(k.x, k.y, k.r, paint('#000000', 1 - shade))
  }
  // Behind: the far half of the band and the far coins.
  band(false)
  for (const k of ring.filter((k) => k.depth < 0).sort((a, b) => a.depth - b.depth)) coin(k)
  // The planet: atmosphere, then the lit sphere.
  if (mono) {
    c.drawCircle(cx, cy, R, paint('#FFFFFF'))
  } else {
    const atmo = paint(CRIMSON.a, 0.55)
    atmo.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, R * 0.22, false))
    c.drawCircle(cx, cy, R * 1.04, atmo)
    const body = new CK.Paint()
    body.setAntiAlias(true)
    body.setShader(
      CK.Shader.MakeRadialGradient(
        [cx - R * 0.38, cy - R * 0.42],
        R * 1.55,
        [color(CRIMSON.hi), color(CRIMSON.a), color(CRIMSON.b), color(CRIMSON.deep)],
        [0, 0.28, 0.62, 1],
        CK.TileMode.Clamp,
      ),
    )
    c.drawCircle(cx, cy, R, body)
  }
  // In front: the near half of the band and the near coins.
  if (mono) {
    // A gap where the band crosses the planet, so the silhouette reads.
    c.save()
    c.translate(cx, cy)
    c.rotate((TILT * 180) / Math.PI, 0, 0)
    c.clipRect(CK.LTRBRect(-s, 0, s, s), CK.ClipOp.Intersect, true)
    const gap = paint('#000000')
    gap.setBlendMode(CK.BlendMode.Clear)
    gap.setStyle(CK.PaintStyle.Stroke)
    gap.setStrokeWidth(s * 0.04)
    c.drawOval(CK.LTRBRect(-rx, -ry, rx, ry), gap)
    c.restore()
  }
  band(true)
  for (const k of ring.filter((k) => k.depth >= 0).sort((a, b) => a.depth - b.depth)) coin(k)
}

function space(c, size) {
  const p = new CK.Paint()
  p.setShader(
    CK.Shader.MakeLinearGradient(
      [0, 0],
      [0, size],
      SPACE.map((h) => color(h)),
      null,
      CK.TileMode.Clamp,
    ),
  )
  c.drawRect(CK.LTRBRect(0, 0, size, size), p)
  const neb = new CK.Paint()
  neb.setShader(
    CK.Shader.MakeRadialGradient(
      [size * 0.78, size * 0.22],
      size * 0.75,
      [color('#8A0A2C', 0.3), color('#8A0A2C', 0)],
      null,
      CK.TileMode.Clamp,
    ),
  )
  c.drawRect(CK.LTRBRect(0, 0, size, size), neb)
  const star = paint('#FFFFFF')
  let s = 11
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  for (let i = 0; i < 28; i++) {
    star.setAlphaf(0.25 + 0.5 * rnd())
    c.drawCircle(rnd() * size, rnd() * size, size * (0.0015 + 0.002 * rnd()), star)
  }
}

// Full icon (legacy launchers, the store listing): the mark on space, filling most of the square.
render(1024, (c, n) => (space(c, n), drawMark(c, n / 2, n / 2, n * 0.8)), 'icon.png')
render(48, (c, n) => (space(c, n), drawMark(c, n / 2, n / 2, n * 0.86)), 'favicon.png')
// Adaptive icon: the launcher masks to its own shape and may show only the middle 66 of 108 dp, so the mark
// stays inside that safe zone.
render(1024, (c, n) => drawMark(c, n / 2, n / 2, n * 0.56), 'android-icon-foreground.png')
render(1024, (c, n) => space(c, n), 'android-icon-background.png')
render(1024, (c, n) => drawMark(c, n / 2, n / 2, n * 0.56, true), 'android-icon-monochrome.png')
