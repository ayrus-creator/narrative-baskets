import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react-native'
import { useSharedValue } from 'react-native-reanimated'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }))
import { LANE_TURNS, ORBIT_SPEEDUP, OrbitSystem, coinSpin, frameFor, phases, planetSize } from '@/components/orbit'
import { coinSizeOf, thickOf } from '@/components/chrome-coin'
import { ThemeCard, WatchCard } from '@/components/theme-cards'
import { MAX_ANIMATED_CARDS, RowVisibility } from '@/components/theme-list'
import { ORBIT_REST, useOrbitClock } from '@/lib/orbit'
import { scrollSource } from '@/lib/scroll-activity'
import { COOLING_SLOWDOWN, Planet, bodyKind, heatTurnMs } from '@/components/planet'
import {
  bodyLayers,
  bodyScale,
  coronaOf,
  flaresOf,
  giantMix,
  glowOf,
  lensOf,
  orbitSpeedOf,
  planetMix,
  resetSeenTemperatures,
  sunMix,
  swapSeenTemperature,
  temperatureOf,
} from '@/lib/heat-body'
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
  it('one heat scale: stars from 30 up, a cold planet below; label-only themes sit mid-band', () => {
    expect([bodyKind(95), bodyKind(60), bodyKind(40), bodyKind(29)]).toEqual(['star', 'star', 'star', 'planet'])
    expect([temperatureOf(null, 'HOT'), temperatureOf(undefined, 'WARM'), temperatureOf(null, 'COOLING')]).toEqual([
      70, 45, 15,
    ])
    expect(temperatureOf(120)).toBe(100)
  })

  it('the body morphs continuously: size, glow, corona, flares and lens grow with heat, no jumps', () => {
    for (const f of [bodyScale, glowOf, coronaOf, flaresOf, lensOf, sunMix, giantMix]) {
      let prev = -1
      for (let t = 0; t <= 100; t += 0.5) {
        const v = f(t)
        expect(v).toBeGreaterThanOrEqual(prev - 1e-9)
        if (prev >= 0) expect(v - prev).toBeLessThan(0.08)
        prev = v
      }
    }
    // Giant at max size with a full corona, flares and lens glow; a cold planet small, with no glow at all.
    expect([bodyScale(100), coronaOf(100), flaresOf(100), lensOf(100)]).toEqual([1, 1, 1, 1])
    expect([glowOf(10), coronaOf(10), planetMix(10)]).toEqual([0, 0, 1])
    expect(bodyScale(10)).toBeLessThan(0.7)
    // The star/planet cross-fade is gradual (25 to 35).
    expect(planetMix(30)).toBeCloseTo(0.5)
    // Steady stars (30-55) fade their corona; the giant band (85+) has flares.
    expect(coronaOf(40)).toBeLessThan(coronaOf(70))
    expect(flaresOf(90)).toBeGreaterThan(0.9)
  })

  it('coins orbit faster the hotter the body: a cold planet 1.6x slower, a giant fastest', () => {
    expect(COOLING_SLOWDOWN).toBe(1.6)
    expect(heatTurnMs(40_000, undefined, 0)).toBe(40_000 * COOLING_SLOWDOWN)
    expect(heatTurnMs(40_000, undefined, 55)).toBe(40_000)
    expect(heatTurnMs(40_000, undefined, 100)).toBeLessThan(heatTurnMs(40_000, undefined, 85))
    expect(heatTurnMs(40_000, undefined, 85)).toBeLessThan(40_000)
    expect(orbitSpeedOf(100)).toBeGreaterThan(orbitSpeedOf(60))
    // Label only (older data): Rising faster than Steady, Fading slower.
    expect(heatTurnMs(40_000, 'HOT')).toBeLessThan(heatTurnMs(40_000, 'WARM'))
    expect(heatTurnMs(40_000, 'COOLING')).toBeGreaterThan(heatTurnMs(40_000, 'WARM'))
  })

  it('a cold planet mounts no star layers and a cool star no lens; a morph mounts what it passes through', () => {
    expect(bodyLayers(10, 10)).toEqual({ planet: true, star: false, corona: false, lens: false })
    expect(bodyLayers(60, 60)).toEqual({ planet: false, star: true, corona: true, lens: false })
    expect(bodyLayers(20, 92)).toEqual({ planet: true, star: true, corona: true, lens: true })
  })

  it("morphs once per change: the last visit's heat, then nothing until it changes again", async () => {
    resetSeenTemperatures()
    expect(await swapSeenTemperature('ai', 62)).toBeNull()
    expect(await swapSeenTemperature('ai', 62)).toBeNull()
    expect(await swapSeenTemperature('ai', 88)).toBe(62)
    expect(await swapSeenTemperature('ai', 88)).toBeNull()
  })

  it('names the body for screen readers: a star when Rising, a planet otherwise', async () => {
    setMotionOverride(true)
    const star = await render(<Planet id="artificial-intelligence" name="AI" size={80} temperature={92} />)
    expect(star.getByLabelText('AI star')).toBeTruthy()
    await cleanup()
    const cold = await render(<Planet id="gaming" name="Gaming" size={80} temperature={12} />)
    expect(cold.getByLabelText('Gaming planet')).toBeTruthy()
    await cleanup()
    // Label only: Fading is a cold planet, Steady and Rising stars.
    const fading = await render(<Planet id="gaming" name="Gaming" size={80} heat="COOLING" />)
    expect(fading.getByLabelText('Gaming planet')).toBeTruthy()
    await cleanup()
    const morph = await render(<Planet id="ai" name="AI" size={80} temperature={90} morphFrom={15} />)
    expect(morph.getByLabelText('AI star')).toBeTruthy()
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

  it('is one Skia canvas behind everything, hidden from screen readers and from touches', async () => {
    function Host() {
      const clock = useSharedValue(0)
      return <SpaceBackground clock={clock} />
    }
    const s = await render(<Host />)
    const bg = s.getByTestId('space-background', { includeHiddenElements: true })
    expect(bg.props.pointerEvents).toBe('none')
    expect(bg.props.importantForAccessibility).toBe('no-hide-descendants')
    expect(s.getAllByTestId('skia-canvas', { includeHiddenElements: true })).toHaveLength(1)
    // Still stars go into a cached picture; only TWINKLERS are drawn per frame.
    expect(splitSky(makeSky()).twinkle).toHaveLength(TWINKLERS)
    expect(TWINKLERS).toBe(10)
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

    expect(RING_COINS_LITE).toBe(7)
  })
})

describe('coins orbiting their planet', () => {
  it('moons ride one tidy ring: same plane, evenly spaced, close to a hero-sized planet', () => {
    const f = frameFor(340, 200, 4)
    // The planet is the hero: about 42% of the card width.
    expect(planetSize(f) / 340).toBeGreaterThan(0.38)
    // The moons ride just outside it, not scattered far away.
    expect(f.rx).toBeLessThan(planetSize(f) * 1.0)
    expect(f.rx).toBeGreaterThan(planetSize(f) * 0.5)
    expect(phases(4)).toEqual([0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2])
    // 1.5x the earlier 1.8.
    expect(ORBIT_SPEEDUP).toBe(2.7)
  })

  it('each coin turns on its own axis at a slightly different rate, seamless over one loop', () => {
    const spins = [0, 1, 2, 3, 4].map((i) => coinSpin(i).k)
    expect(new Set(spins).size).toBe(5)
    for (const k of spins) expect(Number.isInteger(k * LANE_TURNS)).toBe(true)
  })

  it('coins are sized by market cap (log scale, clamped) and bigger ones are thicker', () => {
    const caps = [1e7, 1e9, 1e11]
    const [small, mid, big] = caps.map((c) => coinSizeOf(c, caps))
    expect(small).toBeCloseTo(0.78)
    expect(big).toBeCloseTo(1.18)
    expect(mid).toBeCloseTo(0.98)
    expect(coinSizeOf(null, caps)).toBe(1)
    expect(thickOf(big!)).toBeGreaterThan(thickOf(small!))
  })

  it('in a list the first 3 cards on screen animate (also while it scrolls); offscreen ones are a still frame', () => {
    expect(MAX_ANIMATED_CARDS).toBe(3)
    const seen: string[] = []
    const v = new RowVisibility((n) => seen.push(n.id))
    expect(v.isActive('t-a')).toBe(false)
    let calls = 0
    const off = v.subscribe(() => calls++)
    const row = (id: string, type = 'theme') => ({
      key: `t-${id}`,
      isViewable: true,
      item: { type, key: `t-${id}`, n: { id } },
    })
    // A card counts as soon as a third of it shows, with no settle delay: nothing waits for the scroll to stop.
    expect(v.viewabilityConfig).toEqual({ itemVisiblePercentThreshold: 35, minimumViewTime: 0 })
    v.onViewableItemsChanged({
      viewableItems: [row('a'), row('b'), row('c'), row('d'), row('s', 'section')] as never,
    })
    expect(['t-a', 't-b', 't-c', 't-d'].map(v.isActive)).toEqual([true, true, true, false])
    expect(calls).toBe(1)
    // Theme screens of cards in view are prefetched.
    expect(seen).toEqual(['a', 'b', 'c', 'd'])
    // The same set again: no re-render.
    v.onViewableItemsChanged({ viewableItems: [row('a'), row('b'), row('c')] as never })
    expect(calls).toBe(1)
    // Scrolled on: the card that left pauses, the one that arrived starts.
    v.onViewableItemsChanged({ viewableItems: [row('b'), row('c'), row('d')] as never })
    expect(['t-a', 't-d'].map(v.isActive)).toEqual([false, true])
    off()
  })

  it('the orbit clock keeps turning while a list scrolls (it used to freeze)', async () => {
    setMotionOverride(true)
    const scroll = scrollSource()
    scroll.onScrollBeginDrag()
    const { result } = await renderHook(() => useOrbitClock({ turnMs: 1000 }))
    // The test animation driver jumps straight to the target: the clock left its resting angle.
    expect(result.current.get()).not.toBe(ORBIT_REST)
    scroll.dispose()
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
              staying: { kind: 'flash', label: 'Fast hype · often days' },
              basket: { tokens: [{ coinId: 'a', symbol: 'A', weight: 0.4 }] },
            } as never
          }
        />
      </QueryClientProvider>,
    )
    expect(small.getByTestId('small-orbit')).toBeTruthy()
    expect(small.getByTestId('staying-chip').props.children).toBe('Fast hype · often days')
    await cleanup()
    const forming = await render(
      <WatchCard n={{ ...base, flag: 'watchlist', passingTokens: ['A', 'B'], needed: 3 } as never} />,
    )
    expect(forming.getByText('Forming')).toBeTruthy()
    expect(forming.getByText(/2 safe coins so far \(A, B\); an orbit needs 3\. Not open for launch yet\./)).toBeTruthy()
  })
})
