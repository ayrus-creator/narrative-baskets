import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, describe, expect, it } from 'vitest'
import { OrbitSystem } from '@/components/orbit'
import { COOLING_SLOWDOWN, Planet, bodyKind, heatTurnMs } from '@/components/planet'
import { CoinRing3D, RING_COINS, RING_MAX } from '@/components/coin-ring'
import { STAR_COUNT, STAR_COUNT_LITE, SpaceBackground, makeSky } from '@/components/space-background'
import { RING_COINS_LITE } from '@/components/coin-ring'
import { setLowEndOverride } from '@/lib/device'
import { setMotionOverride } from '@/lib/motion-flag'

afterEach(async () => {
  await cleanup()
  setMotionOverride(false)
  setLowEndOverride(null)
})

type Node = { type?: string; props?: Record<string, unknown>; children?: (Node | string)[] | null }
function count(tree: unknown, pred: (n: Node) => boolean): number {
  let k = 0
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    if (pred(node)) k++
    node.children?.forEach(walk)
  }
  walk(tree)
  return k
}

describe('celestial bodies by heat', () => {
  it('Rising is a star, Steady a ringed planet, Fading a cooling planet (Steady when unknown)', () => {
    expect(bodyKind('HOT')).toBe('star')
    expect(bodyKind('WARM')).toBe('ringed')
    expect(bodyKind('COOLING')).toBe('cooling')
    expect(bodyKind(undefined)).toBe('ringed')
  })

  it('Fading systems turn slower; the others keep their speed', () => {
    expect(heatTurnMs(40_000, 'COOLING')).toBe(40_000 * COOLING_SLOWDOWN)
    expect(heatTurnMs(40_000, 'HOT')).toBe(40_000)
    expect(heatTurnMs(40_000)).toBe(40_000)
  })

  it('names the body for screen readers: a star when Rising, a planet otherwise', async () => {
    setMotionOverride(true)
    const star = await render(<Planet id="artificial-intelligence" name="AI" size={80} heat="HOT" />)
    expect(star.getByLabelText('AI star')).toBeTruthy()
    await cleanup()
    const cold = await render(<Planet id="gaming" name="Gaming" size={80} heat="COOLING" />)
    expect(cold.getByLabelText('Gaming planet')).toBeTruthy()
  })

  it('a theme card system uses the body for its heat', async () => {
    const s = await render(<OrbitSystem id="meme-token" name="Meme" heat="HOT" moons={[{ symbol: 'WIF' }]} />)
    await fireEvent(s.getByLabelText('Meme: 1 moons, WIF'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 120, x: 0, y: 0 } },
    })
    expect(s.getByLabelText('Meme star')).toBeTruthy()
  })
})

describe('space background', () => {
  it('a fixed sky of ~80 stars in three depth layers, the same on every launch', () => {
    const sky = makeSky()
    expect(sky).toHaveLength(3)
    expect(sky.flat(2)).toHaveLength(STAR_COUNT)
    expect(makeSky()).toEqual(sky)
    // Far layers have more, smaller stars.
    expect(sky[0]!.flat().length).toBeGreaterThan(sky[2]!.flat().length)
    for (const s of sky.flat(2)) {
      expect(s.x).toBeGreaterThanOrEqual(0)
      expect(s.x).toBeLessThan(1)
      expect(s.a).toBeGreaterThan(0)
    }
  })

  it('draws the stars and the coin ring behind everything, hidden from screen readers and from touches', async () => {
    const s = await render(<SpaceBackground />)
    const bg = s.getByTestId('space-background', { includeHiddenElements: true })
    expect(bg.props.pointerEvents).toBe('none')
    expect(bg.props.importantForAccessibility).toBe('no-hide-descendants')
    const tree = s.toJSON()
    expect(count(tree, (n) => n.type === 'Circle' || n.type === 'RNSVGCircle') >= STAR_COUNT).toBe(true)
    expect(s.getByTestId('coin-ring', { includeHiddenElements: true })).toBeTruthy()
  })

  it('the ring never shows more than 10 coins', async () => {
    const many = [...RING_COINS, ...RING_COINS]
    const s = await render(<CoinRing3D coins={many} bare />)
    const ring = s.getByTestId('coin-ring', { includeHiddenElements: true })
    await fireEvent(ring, 'layout', { nativeEvent: { layout: { width: 360, height: 300 } } })
    const logo = (src: unknown) =>
      [src]
        .flat()
        .some((x) => !!x && typeof x === 'object' && String((x as { uri?: string }).uri).includes('coin-images'))
    const coins = count(s.toJSON(), (n) => !!n.props && 'source' in n.props && logo(n.props.source))
    expect(RING_MAX).toBe(10)
    expect(coins).toBe(10)
    expect(ring.props.style).not.toContainEqual({ backgroundColor: '#000' })
  })

  it('low-end phones get half the stars in half the animated groups, and 7 ring coins', async () => {
    const lite = makeSky(7, true)
    expect(lite.flat(2)).toHaveLength(STAR_COUNT_LITE)
    expect(STAR_COUNT_LITE).toBe(STAR_COUNT / 2)
    expect(lite.map((groups) => groups.length)).toEqual([2, 2, 2])
    expect(makeSky().map((groups) => groups.length)).toEqual([4, 4, 4])

    setLowEndOverride(true)
    const s = await render(<SpaceBackground />)
    const ring = s.getByTestId('coin-ring', { includeHiddenElements: true })
    await fireEvent(ring, 'layout', { nativeEvent: { layout: { width: 360, height: 300 } } })
    const tree = s.toJSON()
    expect(count(tree, (n) => n.type === 'Circle' || n.type === 'RNSVGCircle')).toBe(STAR_COUNT_LITE)
    const logo = (src: unknown) =>
      [src]
        .flat()
        .some((x) => !!x && typeof x === 'object' && String((x as { uri?: string }).uri).includes('coin-images'))
    expect(count(tree, (n) => !!n.props && 'source' in n.props && logo(n.props.source))).toBe(RING_COINS_LITE)
  })
})
