import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api'
import { isTransient, plainError, retryTransient } from '@/lib/errors'

describe('plain errors', () => {
  it('server errors become plain sentences, with the technical text as detail', () => {
    const e = plainError(new ApiError(422, 'needs 5, has 0', { code: 'insufficient_balance' }))
    expect(e).toMatchObject({ text: expect.stringMatching(/enough demo USDC/), needsUsdc: true })
    expect(e.detail).toMatch(/422 insufficient_balance: needs 5, has 0/)
    expect(plainError(new ApiError(0, "Can't reach")).text).toMatch(/internet connection/)
    expect(plainError(new ApiError(503, 'warming', { code: 'treasury_empty' })).text).toMatch(/try again later/)
    expect(plainError(new ApiError(500, 'TypeError: x is undefined')).text).not.toMatch(/TypeError/)
  })

  it('wallet errors never show the raw code in the text', () => {
    const e = plainError(Object.assign(new Error('declined'), { code: -3 }))
    expect(e.text).toBe('You declined in the wallet, so nothing happened.')
    expect(e.detail).toMatch(/ERROR_NOT_SIGNED/)
  })

  it('retries only transient failures', () => {
    expect(isTransient(new ApiError(503, 'x'))).toBe(true)
    expect(isTransient(new ApiError(0, 'x'))).toBe(true)
    expect(isTransient(new ApiError(404, 'x'))).toBe(false)
    expect(retryTransient(3, new ApiError(503, 'x'))).toBe(true)
    expect(retryTransient(30, new ApiError(503, 'x'))).toBe(false)
  })
})
