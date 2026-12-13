import {
  getBase58Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getUtf8Decoder,
} from '@solana/kit'
import { describe, expect, it, vi } from 'vitest'
import { blockhashOffset, withBlockhash } from '@/lib/blockhash'
import { MEMO_PROGRAM, memoTransaction, mwaLog, onMwaLog } from '@/lib/smoke-test'

const b58 = (b: Uint8Array) => getBase58Decoder().decode(b)
const PAYER = b58(new Uint8Array(32).fill(3))
const HASH = b58(new Uint8Array(32).fill(4))

describe('memoTransaction', () => {
  it('is an unsigned legacy transaction: the payer, one Memo instruction, no lookup tables', () => {
    const wire = memoTransaction(PAYER, HASH, 100)
    const tx = getTransactionDecoder().decode(wire)
    const m = getCompiledTransactionMessageDecoder().decode(tx.messageBytes)
    if (m.version !== 'legacy') throw new Error(`expected legacy, got v${m.version}`)
    expect(m.staticAccounts).toEqual([PAYER, MEMO_PROGRAM])
    expect(m.header.numSignerAccounts).toBe(1)
    expect(m.lifetimeToken).toBe(HASH)
    expect((m as { addressTableLookups?: unknown[] }).addressTableLookups ?? []).toEqual([])
    expect(m.instructions).toHaveLength(1)
    expect(m.staticAccounts[m.instructions[0]!.programAddressIndex]).toBe(MEMO_PROGRAM)
    expect(getUtf8Decoder().decode(m.instructions[0]!.data!)).toBe('narrative-baskets test')
    expect(Object.values(tx.signatures)).toEqual([null])
    expect(wire.length).toBeLessThan(200)
  })

  it('takes a fresh blockhash the same way the swaps do', () => {
    const fresh = b58(new Uint8Array(32).fill(8))
    const out = withBlockhash(memoTransaction(PAYER, HASH, 100), fresh)
    expect(b58(out.subarray(blockhashOffset(out), blockhashOffset(out) + 32))).toBe(fresh)
  })
})

describe('mwaLog', () => {
  it('prints with the [MWA] prefix and passes lines to listeners until they unsubscribe', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const seen: string[] = []
    const off = onMwaLog((l) => seen.push(l))
    mwaLog('-> authorize', { a: 1 })
    off()
    mwaLog('after')
    expect(spy).toHaveBeenCalledWith('[MWA]', '-> authorize', { a: 1 })
    expect(seen).toEqual(['-> authorize {"a":1}'])
    spy.mockRestore()
  })
})
