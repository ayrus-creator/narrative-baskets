import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }))
import { LANE_TURNS, OrbitSystem, moonLane } from '@/components/orbit'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { RowVisibility } from '@/components/theme-list'
import { COOLING_SLOWDOWN, Planet, RISING_SPEEDUP, bodyKind, heatTurnMs } from '@/components/planet'
import { CoinRing3D, RING_COINS, RING_MAX } from '@/components/coin-ring'
import {
  STAR_COUNT,
  STAR_COUNT_LITE,
  SpaceBackground,
  TWINKLERS,
  makeSky,
  splitSky,
} from '@/components/space-background'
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

  it('Fading systems turn 1.6x slower, Rising a bit faster, Steady at the base speed', () => {
    expect(COOLING_SLOWDOWN).toBe(1.6)
    expect(heatTurnMs(40_000, 'COOLING')).toBe(40_000 * COOLING_SLOWDOWN)
    expect(heatTurnMs(40_000, 'HOT')).toBe(40_000 / RISING_SPEEDUP)
    expect(heatTurnMs(40_000, 'HOT')).toBeLessThan(40_000)
    expect(heatTurnMs(40_000, 'WARM')).toBe(40_000)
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
    // The still stars are drawn once as SVG circles; only TWINKLERS are animated views.
    expect(count(tree, (n) => n.type === 'Circle' || n.type === 'RNSVGCircle')).toBe(STAR_COUNT - TWINKLERS)
    expect(TWINKLERS).toBe(10)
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

  it('low-end phones get half the stars (still 10 twinkling) and 7 ring coins', async () => {
    const lite = makeSky(7, true)
    expect(lite.flat(2)).toHaveLength(STAR_COUNT_LITE)
    expect(STAR_COUNT_LITE).toBe(STAR_COUNT / 2)
    const split = splitSky(lite)
    expect(split.twinkle).toHaveLength(TWINKLERS)
    expect(split.still).toHaveLength(STAR_COUNT_LITE - TWINKLERS)

    setLowEndOverride(true)
    const s = await render(<SpaceBackground />)
    const ring = s.getByTestId('coin-ring', { includeHiddenElements: true })
    await fireEvent(ring, 'layout', { nativeEvent: { layout: { width: 360, height: 300 } } })
    const tree = s.toJSON()
    expect(count(tree, (n) => n.type === 'Circle' || n.type === 'RNSVGCircle')).toBe(STAR_COUNT_LITE - TWINKLERS)
    const logo = (src: unknown) =>
      [src]
        .flat()
        .some((x) => !!x && typeof x === 'object' && String((x as { uri?: string }).uri).includes('coin-images'))
    expect(count(tree, (n) => !!n.props && 'source' in n.props && logo(n.props.source))).toBe(RING_COINS_LITE)
  })
})

describe('coins orbiting their planet', () => {
  it('each moon has its own lane: a different speed and distance, seamless over one 8-turn loop', () => {
    const frame = { cx: 100, cy: 60, rx: 80, ry: 20, tilt: -0.2, size: 30 }
    const lanes = [0, 1, 2, 3].map((i) => moonLane(frame, i))
    expect(new Set(lanes.map((l) => l.speed)).size).toBe(4)
    expect(new Set(lanes.map((l) => l.frame.rx)).size).toBe(4)
    for (const l of lanes) {
      expect(Number.isInteger(l.speed * LANE_TURNS)).toBe(true)
      expect(l.frame.rx).toBeGreaterThan(60)
      expect(l.frame.rx).toBeLessThan(95)
    }
  })

  it('only the cards on screen animate: list visibility per row', () => {
    const v = new RowVisibility()
    expect(v.isVisible('t-a')).toBe(true)
    let calls = 0
    const off = v.subscribe(() => calls++)
    v.onViewableItemsChanged({ viewableItems: [{ key: 't-a' }] as never })
    expect(v.isVisible('t-a')).toBe(true)
    expect(v.isVisible('t-b')).toBe(false)
    expect(calls).toBe(1)
    off()
  })

  it('a Small orbit is labelled; a Forming planet says it is forming', async () => {
    const base = {
      id: 'x',
      name: 'X',
      solanaTokenCount: 9,
      heat: { label: 'WARM', score: 0.5 },
      gates: { passed: 3, failed: 6, topFailureReasons: [] },
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
    const small = await render(
      <QueryClientProvider client={qc}>
        <ThemeCard
          n={
            {
              ...base,
              flag: 'basketable',
              small: true,
              basket: { tokens: [{ coinId: 'a', symbol: 'A', weight: 0.4 }] },
            } as never
          }
        />
      </QueryClientProvider>,
    )
    expect(small.getByTestId('small-orbit')).toBeTruthy()
    await cleanup()
    const forming = await render(
      <WatchCard n={{ ...base, flag: 'watchlist', passingTokens: ['A', 'B'], needed: 3 } as never} />,
    )
    expect(forming.getByText('Forming')).toBeTruthy()
    expect(forming.getByText(/2 safe coins so far \(A, B\); an orbit needs 3\. Not open for launch yet\./)).toBeTruthy()
  })
})
