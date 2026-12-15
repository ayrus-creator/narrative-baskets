import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { Image as CachedImage } from 'expo-image'
import { afterEach, describe, expect, it } from 'vitest'
import { OrbitLaunch } from '@/components/celebrate'
import { ChromeCoin, metalOf, mixHex } from '@/components/chrome-coin'
import { CoinRing3D, RING_COINS, ringPose } from '@/components/coin-ring'
import { TINT_OVERRIDES, coinTint } from '@/lib/coin-colors'
import { knownLogo } from '@/lib/known-coins'
import { setMotionOverride } from '@/lib/motion-flag'
import { holdRings, ringsHeld } from '@/lib/ring-pause'

type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null }
/** Every `source` prop in the rendered tree. */
function sources(tree: unknown): unknown[] {
  const out: unknown[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    if (node.props && 'source' in node.props) out.push(...[node.props.source].flat())
    node.children?.forEach(walk)
  }
  walk(tree)
  return out
}
const uris = (tree: unknown) =>
  sources(tree)
    .map((x) => (x && typeof x === 'object' && 'uri' in x ? (x as { uri: string }).uri : null))
    .filter((u): u is string => !!u)

afterEach(async () => {
  await cleanup()
  setMotionOverride(false)
})

describe('ring geometry', () => {
  it('front coins are full size and bright, back coins ~0.55 and dark', () => {
    const front = ringPose(Math.PI / 2)
    const back = ringPose(-Math.PI / 2)
    expect(front.scale).toBeCloseTo(1)
    expect(back.scale).toBeCloseTo(0.55)
    expect(front.opacity).toBeGreaterThan(back.opacity * 3)
    expect(front.depth).toBeGreaterThan(back.depth)
  })

  it('each coin turns on its own axis: face-on at the front, edge-on at the sides', () => {
    expect(ringPose(Math.PI / 2).turn).toBeCloseTo(1)
    expect(ringPose(0).turn).toBeLessThan(0.1)
    expect(ringPose(Math.PI).turn).toBeLessThan(0.1)
  })
})

describe('CoinRing3D', () => {
  it('draws 10 real-logo coins, prefetches the logos, and is hidden from screen readers', async () => {
    const s = await render(<CoinRing3D height={300} />)
    const ring = s.getByTestId('coin-ring', { includeHiddenElements: true })
    await fireEvent(ring, 'layout', { nativeEvent: { layout: { width: 360, height: 300 } } })
    expect(RING_COINS).toHaveLength(10)
    expect(CachedImage.prefetch).toHaveBeenCalledWith(
      RING_COINS.map((c) => c.image),
      'memory-disk',
    )
    const logos = uris(s.toJSON()).filter((u) => u.includes('coin-images.coingecko.com'))
    expect(new Set(logos).size).toBe(10)
    expect(ring.props.importantForAccessibility).toBe('no-hide-descendants')
  })

  it('holds still while a celebration runs, and resumes after', async () => {
    setMotionOverride(true)
    expect(ringsHeld()).toBe(false)
    const s = await render(<OrbitLaunch id="x" name="X" moons={[{ symbol: 'WIF' }]} label="You’re in orbit" />)
    expect(ringsHeld()).toBe(true)
    await s.unmount()
    expect(ringsHeld()).toBe(false)
  })

  it('holds count, so overlapping holds work and a release is idempotent', () => {
    const a = holdRings()
    const b = holdRings()
    a()
    a()
    expect(ringsHeld()).toBe(true)
    b()
    expect(ringsHeld()).toBe(false)
  })
})

describe('the same coin everywhere', () => {
  it('every coin is a thick metal disc: back, edge band and face, with the logo crisp on the face', async () => {
    const s = await render(<ChromeCoin symbol="USDC" size={60} />)
    const tree = s.toJSON()
    expect(uris(tree)).toContain(knownLogo('USDC'))
    // Drawn, not a bitmap: the only image is the logo.
    expect(sources(tree)).toHaveLength(1)
    expect(s.getByTestId('coin')).toBeTruthy()
    // USDC's own blue runs through the metal.
    expect(JSON.stringify(tree)).toContain(metalOf(TINT_OVERRIDES.USDC!).back)
  })

  it('each coin is tinted its own colour: hand-picked for the best known, silver when unknown', async () => {
    expect(coinTint('BTC')).toEqual(TINT_OVERRIDES.BTC)
    expect(coinTint('$sol')).toEqual(['#9945FF', '#14F1B5'])
    expect(Object.keys(TINT_OVERRIDES).length).toBeGreaterThanOrEqual(30)
    expect(coinTint('ZZZZZ', 'https://coin-images.coingecko.com/x.png')).toBeNull()
    // Two colours: the face runs from one into the other (SOL's purple to teal).
    const sol = metalOf(['#9945FF', '#14F1B5'])
    expect(sol.face[0]).not.toBe(sol.face[3])
    expect(JSON.stringify((await render(<ChromeCoin symbol="SOL" />)).toJSON())).toContain(sol.back)
    expect(metalOf(null).face[1]).toBe(mixHex('#B9BDC5', '#FFFFFF', 0.12))
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080')
  })

  it('unknown coins without a logo show the symbol engraved', async () => {
    const s = await render(<ChromeCoin symbol="ZZZZZ" />)
    expect(s.getByText('ZZZZ')).toBeTruthy()
    expect(knownLogo('$sol')).toBe(knownLogo('SOL'))
  })
})
