/**
 * Diagnose what a wallet gets from POST /swap/build, without signing or sending anything.
 * For each transaction: version, size, fee payer, every address lookup table (exists? active? indices in
 * range?), every instruction (compute budget decoded), the output mint's token program, then
 * simulateTransaction (sigVerify off) with a replaced blockhash and with its own, with full program logs.
 * Also prints how many blocks the blockhash has left.
 *
 *   [SIMPLE=1] node scripts/diagnoseSwaps.mjs [categoryId] [amountUsd] [wallet] [coinId,coinId]
 *   SIMPLE=1 asks for simple routes: legacy transactions without address lookup tables.
 *   API=http://localhost:8787 RPC=https://... node scripts/diagnoseSwaps.mjs artificial-intelligence 1
 */
import { PublicKey, VersionedTransaction } from '@solana/web3.js'

const API = process.env.API || 'https://narrative-baskets.onrender.com'
const RPC = process.env.RPC || 'https://api.mainnet-beta.solana.com'
const WALLET = process.argv[4] || 'D2J1MFUhrogSSgbZq9nCrpzACy4BNcxZNf5Nw7VvXg7B'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const CB = 'ComputeBudget111111111111111111111111111111'

async function rpc(method, params) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 2000 * (i + 1))); continue }
    const j = await r.json()
    if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`)
    return j.result
  }
  throw new Error(`${method}: rate limited`)
}

const category = process.argv[2] || 'artificial-intelligence'
const amountUsd = Number(process.argv[3] || 1)
const res = await fetch(`${API}/swap/build`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userPublicKey: WALLET, inputMint: USDC, amountUsd, categoryId: category, ...(process.argv[5] ? { coinIds: process.argv[5].split(',') } : {}), ...(process.env.SIMPLE ? { simpleRoutes: true } : {}) }) })
const build = await res.json()
if (!res.ok) { console.log('BUILD FAILED', res.status, JSON.stringify(build, null, 1).slice(0, 3000)); process.exit(1) }
console.log(`built ${build.builtAt}, lastValidBlockHeight ${build.lastValidBlockHeight}, warnings ${JSON.stringify(build.warnings)}`)
console.log('totals', JSON.stringify(build.totals), 'balances', JSON.stringify(build.balances))
const height = await rpc('getBlockHeight', [{ commitment: 'confirmed' }])
console.log('current block height', height, '-> blocks left', build.lastValidBlockHeight - height)

const ready = build.legs.filter((l) => l.status === 'ready')
for (const l of build.legs) if (l.status !== 'ready') console.log(`\n### ${l.symbol}: NOT READY: ${l.error}`)

for (const [i, b64] of build.transactions.entries()) {
  const leg = ready[i]
  const bytes = Buffer.from(b64, 'base64')
  const tx = VersionedTransaction.deserialize(bytes)
  const m = tx.message
  console.log(`\n### ${leg.symbol} (${leg.mint}) route ${leg.route.join(' > ')}`)
  console.log(`version ${m.version}, size ${bytes.length} bytes, signatures required ${m.header.numRequiredSignatures}, static keys ${m.staticAccountKeys.length}, blockhash ${m.recentBlockhash}`)
  console.log(`fee payer ${m.staticAccountKeys[0].toBase58()} (wallet ${m.staticAccountKeys[0].toBase58() === WALLET ? 'OK' : 'MISMATCH'})`)
  // Lookup tables
  const lookups = m.addressTableLookups ?? []
  let allKeys = [...m.staticAccountKeys.map((k) => k.toBase58())]
  const w = [], r = []
  for (const lt of lookups) {
    const info = await rpc('getAccountInfo', [lt.accountKey.toBase58(), { encoding: 'base64', commitment: 'confirmed' }])
    let status = 'MISSING'
    let addrs = []
    if (info.value) {
      const data = Buffer.from(info.value.data[0], 'base64')
      const deact = data.readBigUInt64LE(4)
      addrs = []
      for (let o = 56; o + 32 <= data.length; o += 32) addrs.push(new PublicKey(data.subarray(o, o + 32)).toBase58())
      const maxIdx = Math.max(...lt.writableIndexes, ...lt.readonlyIndexes)
      status = `exists, owner ${info.value.owner.slice(0, 8)}…, ${addrs.length} addresses, ${deact === 0xffffffffffffffffn ? 'active' : 'DEACTIVATING/DEACTIVATED slot ' + deact}, max index used ${maxIdx}${maxIdx >= addrs.length ? ' OUT OF RANGE' : ''}`
    }
    console.log(`  ALT ${lt.accountKey.toBase58()}: ${status} (w ${lt.writableIndexes.length}, r ${lt.readonlyIndexes.length})`)
    w.push(...lt.writableIndexes.map((x) => addrs[x])); r.push(...lt.readonlyIndexes.map((x) => addrs[x]))
  }
  allKeys = [...allKeys, ...w, ...r]
  console.log(`  total accounts ${allKeys.length}`)
  // Instructions
  let cuLimit = null, cuPrice = null
  for (const ix of m.compiledInstructions) {
    const prog = allKeys[ix.programIdIndex]
    const d = Buffer.from(ix.data)
    let note = ''
    if (prog === CB) {
      if (d[0] === 2) { cuLimit = d.readUInt32LE(1); note = `SetComputeUnitLimit ${cuLimit}` }
      else if (d[0] === 3) { cuPrice = d.readBigUInt64LE(1); note = `SetComputeUnitPrice ${cuPrice} µlamports/CU` }
      else note = `tag ${d[0]}`
    }
    console.log(`  ix ${prog}${note ? ' ' + note : ''} accounts=${ix.accountKeyIndexes.length} data=${d.length}B disc=${d.subarray(0, 8).toString('hex')}`)
  }
  if (cuLimit && cuPrice != null) console.log(`  priority fee ≈ ${Number(cuPrice) * cuLimit / 1e6} lamports`)
  // Token program of the output mint
  const mi = await rpc('getAccountInfo', [leg.mint, { encoding: 'base64', commitment: 'confirmed' }])
  console.log(`  output mint owner: ${mi.value?.owner}${mi.value?.owner === TOKEN_2022 ? ' (TOKEN-2022)' : ''}, mint data ${mi.value ? Buffer.from(mi.value.data[0], 'base64').length : '?'} bytes`)
  // Simulate
  const sim = await rpc('simulateTransaction', [b64, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', innerInstructions: false }])
  console.log(`  SIM err=${JSON.stringify(sim.value.err)} unitsConsumed=${sim.value.unitsConsumed} (limit ${cuLimit})`)
  for (const line of sim.value.logs ?? []) console.log('    | ' + line)
  // Also simulate WITHOUT replacing the blockhash (what a wallet does with our blockhash)
  const sim2 = await rpc('simulateTransaction', [b64, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' }])
  console.log(`  SIM (own blockhash) err=${JSON.stringify(sim2.value.err)} unitsConsumed=${sim2.value.unitsConsumed}`)
}
