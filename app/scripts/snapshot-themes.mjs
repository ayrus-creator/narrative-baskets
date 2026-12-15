#!/usr/bin/env node
// Bundles a recent theme list into the app (assets/themes-fallback.json), the first-launch fallback when the phone
// has no saved list and the server has no snapshot yet (e.g. just restarted). Run before a final build:
//   npm run snapshot:themes                         (uses EXPO_PUBLIC_API_URL or the default server)
//   npm run snapshot:themes -- https://my-server     (another server)
// A sleeping or warming server is retried for up to 6 minutes.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = (process.argv[2] || process.env.EXPO_PUBLIC_API_URL || 'https://narrative-baskets.onrender.com').replace(
  /\/+$/,
  '',
)
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'themes-fallback.json')
const deadline = Date.now() + 6 * 60_000

for (let attempt = 1; ; attempt++) {
  try {
    const res = await fetch(`${base}/narratives?lite=1`, { headers: { accept: 'application/json' } })
    if (res.ok) {
      const data = await res.json()
      if (!Array.isArray(data.narratives)) throw new Error('unexpected response')
      writeFileSync(out, `${JSON.stringify({ at: Date.now(), data })}\n`)
      console.log(
        `wrote ${out}: ${data.narratives.length} ready to launch, ${data.watchlist.length} forming (server snapshot ${data.updatedAt})`,
      )
      process.exit(0)
    }
    console.log(`attempt ${attempt}: HTTP ${res.status}${res.status === 503 ? ' (server still preparing)' : ''}`)
  } catch (e) {
    console.log(`attempt ${attempt}: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (Date.now() > deadline) {
    console.error('gave up: the server did not answer with themes in 6 minutes; the old bundled list is kept')
    process.exit(1)
  }
  await new Promise((r) => setTimeout(r, 15_000))
}
