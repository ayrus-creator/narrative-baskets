import { describe, expect, it } from 'vitest'
import { AppConfig } from '@/constants/app-config'
import { api, ApiError, USDC_MINT } from '@/lib/api'

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    seen.url = url
    seen.init = init
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
}

describe('api client', () => {
  it('reads the server URL from config (EXPO_PUBLIC_API_URL, default the Render server)', () => {
    expect(AppConfig.apiUrl).toBe(
      process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || 'https://narrative-baskets.onrender.com',
    )
  })

  it('POSTs /swap/build with a JSON body and no credentials', async () => {
    const seen: { url?: string; init?: RequestInit } = {}
    await api.buildSwap(
      { userPublicKey: 'U', inputMint: USDC_MINT, amountUsd: 5, categoryId: 'meme-token' },
      fakeFetch(200, { legs: [] }, seen),
    )
    expect(seen.url).toBe(`${AppConfig.apiUrl}/swap/build`)
    expect(seen.init?.method).toBe('POST')
    expect(JSON.parse(String(seen.init?.body))).toEqual({
      userPublicKey: 'U',
      inputMint: USDC_MINT,
      amountUsd: 5,
      categoryId: 'meme-token',
    })
    const headers = seen.init?.headers as Record<string, string>
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('authorization')
    expect(Object.keys(headers).some((h) => /key/i.test(h))).toBe(false)
  })

  it('surfaces the server error message', async () => {
    await expect(api.basket('x', fakeFetch(404, { error: 'x is not a basketable theme' }))).rejects.toMatchObject({
      status: 404,
      message: 'x is not a basketable theme',
    })
    await expect(api.narratives(fakeFetch(503, { error: 'warming up' }))).rejects.toMatchObject({
      status: 503,
      message: expect.stringMatching(/still preparing/),
    })
  })

  it('reports an unreachable server', async () => {
    const down = (async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof fetch
    await expect(api.narratives(down)).rejects.toBeInstanceOf(ApiError)
    await expect(api.narratives(down)).rejects.toMatchObject({
      status: 0,
      message: expect.stringMatching(/^Can't reach the server/),
    })
  })
})
