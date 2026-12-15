import { cleanup, render } from '@testing-library/react-native'
import { useSharedValue } from 'react-native-reanimated'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A stricter Skia than the shared no-op mock: it behaves like Skia 2.14 on device, where `Skia.Font` throws
 * "Expected Typeface but got non-object" unless it is handed a real Typeface. Regression for the launch crash
 * (coinArt ← useCoinArts ← SpaceBackground).
 */
const skia = vi.hoisted(() => ({
  /** What FontMgr.System().matchFamilyStyle returns (undefined: the device found no typeface). */
  typeface: undefined as unknown,
  /** Make every surface's drawing throw (a broken coin draw). */
  surfaceThrows: false,
  /** Make PictureRecorder throw (a broken background draw). */
  recorderThrows: false,
  fontCalls: [] as unknown[],
}))

vi.mock('@shopify/react-native-skia', async () => {
  const React = await import('react')
  const { View } = await import('react-native')
  const deep = (): unknown =>
    new Proxy(function () {}, {
      get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
      apply: () => deep(),
    })
  const Font = (tf: unknown, _size?: number) => {
    skia.fontCalls.push(tf)
    if (tf === null || typeof tf !== 'object') throw new Error('Expected Typeface but got non-object')
    return deep()
  }
  const special: Record<string | symbol, unknown> = {
    Font,
    FontMgr: { System: () => ({ matchFamilyStyle: () => skia.typeface }) },
    Data: { fromURI: async () => deep() },
    Surface: {
      Make: () => {
        if (skia.surfaceThrows) throw new Error('surface draw failed')
        return deep()
      },
    },
    PictureRecorder: () => {
      if (skia.recorderThrows) throw new Error('recorder failed')
      return deep()
    },
  }
  const Skia = new Proxy({}, { get: (_t, k) => (k in special ? special[k] : deep()) })
  return {
    Skia,
    TileMode: deep(),
    BlendMode: deep(),
    BlurStyle: deep(),
    FontWeight: { Bold: 700 },
    useFont: () => null,
    Canvas: ({ style }: { style?: object }) => React.createElement(View, { testID: 'skia-canvas', style }),
    Picture: () => null,
  }
})

import { CanvasBoundary } from '@/components/canvas-boundary'
import { SpaceBackground } from '@/components/space-background'
import { SpinningCoin } from '@/components/skia-coin'
import { coinArt, resetCoinArtCache, symbolFont } from '@/lib/skia/coin-art'

beforeEach(() => {
  skia.typeface = undefined
  skia.surfaceThrows = false
  skia.recorderThrows = false
  skia.fontCalls = []
  resetCoinArtCache()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
})

describe('coin art on a device without a typeface', () => {
  it('never calls Skia.Font without a typeface, and still draws the coin', () => {
    expect(symbolFont(20)).toBeNull()
    expect(() => coinArt('NOLOGO', null, null)).not.toThrow()
    expect(coinArt('NOLOGO2', ['#FF0000', '#00FF00'], null)).not.toBeNull()
    expect(skia.fontCalls).toEqual([])
  })

  it('uses the system typeface when there is one', () => {
    const tf = { __typename__: 'Typeface' }
    skia.typeface = tf
    expect(coinArt('SYM', null, null)).not.toBeNull()
    expect(skia.fontCalls).toEqual([tf])
  })

  it('falls back to a plain coin (or nothing) when drawing throws, never crashing', () => {
    skia.surfaceThrows = true
    expect(() => coinArt('BROKEN', null, null)).not.toThrow()
  })
})

describe('canvas error boundaries', () => {
  it('shows the fallback when a canvas child throws', async () => {
    const Boom = () => {
      throw new Error('draw bug')
    }
    const s = await render(
      <CanvasBoundary name="test" fallback={null}>
        <Boom />
      </CanvasBoundary>,
    )
    expect(s.toJSON()).toBeNull()
  })

  it('SpaceBackground mounts with no typeface, and falls back to the plain gradient if drawing fails', async () => {
    function Host() {
      const clock = useSharedValue(0)
      return <SpaceBackground clock={clock} />
    }
    const ok = await render(<Host />)
    expect(ok.getByTestId('space-background', { includeHiddenElements: true })).toBeTruthy()
    await cleanup()

    skia.recorderThrows = true
    const onReady = vi.fn()
    function Broken() {
      const clock = useSharedValue(0)
      return <SpaceBackground clock={clock} onReady={onReady} />
    }
    const s = await render(<Broken />)
    expect(s.getByTestId('space-fallback', { includeHiddenElements: true })).toBeTruthy()
    // The splash isn't left waiting on a background that will never be ready.
    expect(onReady).toHaveBeenCalled()
  })

  it('SpinningCoin falls back to a plain circle if its canvas fails', async () => {
    skia.recorderThrows = true
    const s = await render(<SpinningCoin symbol="SOL" size={120} />)
    expect(s.getByTestId('coin-fallback')).toBeTruthy()
  })
})
