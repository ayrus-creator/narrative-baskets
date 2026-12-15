import * as Haptics from 'expo-haptics'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Animated, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrbitCapture, OrbitLaunch, launchLabel, orbitLabel } from '@/components/celebrate'
import { OrbitSystem } from '@/components/orbit'
import { planetIcon } from '@/components/planet'
import { CountUp, Stagger } from '@/components/motion'
import { setMotionOverride } from '@/lib/motion-flag'
import { fadeInterpolator, fadeSpec, vaultInterpolator, vaultSpec } from '@/lib/transitions'

const COINS = [{ symbol: 'WIF' }, { symbol: 'BONK' }, { symbol: 'POPCAT' }, { symbol: 'MEW' }]

beforeEach(() => setMotionOverride(true))
afterEach(async () => {
  await cleanup()
  setMotionOverride(false)
  vi.clearAllMocks()
})

const layout = (h = 400) => ({ nativeEvent: { layout: { width: 360, height: h, x: 0, y: 0 } } })

describe('Launch: into orbit', () => {
  it('a USDC coin splits into the moons; a tick per moon, a thud, confetti, "You’re in orbit"', async () => {
    const s = await render(
      <OrbitLaunch id="artificial-intelligence" name="AI" moons={COINS} label={launchLabel('AI', 4)} />,
    )
    await fireEvent(s.getByTestId('orbit-launch'), 'layout', layout())
    await waitFor(() => expect(s.getByText('You’re in orbit: AI, 4 moons')).toBeTruthy())
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(4)
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium)
    expect(s.getByTestId('confetti')).toBeTruthy()
    expect(s.getByLabelText('AI planet')).toBeTruthy()
  })

  it('Leave orbit: the moons merge back into a USDC coin, a tick each, no confetti', async () => {
    const s = await render(
      <OrbitLaunch
        direction="out"
        id="meme-token"
        name="Meme"
        moons={COINS.slice(0, 2)}
        label="Left orbit: 5.00 demo USDC"
      />,
    )
    await fireEvent(s.getByTestId('orbit-launch'), 'layout', layout())
    await waitFor(() => expect(s.getByText('Left orbit: 5.00 demo USDC')).toBeTruthy())
    expect(s.getByLabelText('USDC coin')).toBeTruthy()
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2)
    expect(s.queryByTestId('confetti')).toBeNull()
  })

  it('reduce motion: the moons already in orbit, the label at once, no ticks or confetti', async () => {
    setMotionOverride(false)
    const s = await render(<OrbitLaunch id="ai" name="AI" moons={COINS} label={launchLabel('AI', 4)} />)
    await fireEvent(s.getByTestId('orbit-launch'), 'layout', layout())
    expect(s.getByText('You’re in orbit: AI, 4 moons')).toBeTruthy()
    expect(Haptics.selectionAsync).not.toHaveBeenCalled()
    expect(s.queryByTestId('confetti')).toBeNull()
  })
})

it('Orbit words', () => {
  expect(orbitLabel('AI', 4)).toBe('Your AI orbit: 4 moons')
  expect(orbitLabel(null, 1)).toBe('Your orbit: 1 moon')
  expect(launchLabel('AI', 4)).toBe('You’re in orbit: AI, 4 moons')
})

describe('Capture (preview)', () => {
  it('safe coins are caught into orbit with a tick each; the rest are flung off with their reason', async () => {
    const s = await render(
      <OrbitCapture
        id="meme-token"
        name="Meme"
        moons={COINS.map((c) => ({ ...c, caption: '25%' }))}
        rejected={[{ symbol: 'TRUMP', reason: 'Many coins are still locked.' }]}
      />,
    )
    await fireEvent(s.getByTestId('orbit-capture'), 'layout', layout(300))
    await waitFor(() => expect(Haptics.selectionAsync).toHaveBeenCalledTimes(4))
    expect(s.getAllByLabelText(/ in orbit$/)).toHaveLength(4)
    expect(s.getAllByText('25%')).toHaveLength(4)
    // The flung coin's tag, and the readable list.
    expect(s.getByText('TRUMP: Many coins are still locked.')).toBeTruthy()
    expect(s.getByText('COULDN’T HOLD ORBIT')).toBeTruthy()
    expect(s.getByLabelText("TRUMP couldn't hold orbit: Many coins are still locked.")).toBeTruthy()
    expect(s.getByLabelText('Meme planet')).toBeTruthy()
  })

  it('reduce motion: the moons in orbit and the reasons as a list, nothing flies', async () => {
    setMotionOverride(false)
    const s = await render(
      <OrbitCapture id="x" name="X" moons={COINS} rejected={[{ symbol: 'TRUMP', reason: 'Locked.' }]} />,
    )
    await fireEvent(s.getByTestId('orbit-capture'), 'layout', layout(300))
    expect(s.queryByText('TRUMP: Locked.')).toBeNull()
    expect(s.getByLabelText("TRUMP couldn't hold orbit: Locked.")).toBeTruthy()
    expect(Haptics.selectionAsync).not.toHaveBeenCalled()
  })
})

describe('planets', () => {
  it('picks the theme icon, or falls back to the first letter', () => {
    expect(planetIcon('artificial-intelligence', 'Artificial Intelligence (AI)')).toBe('chip')
    expect(planetIcon('ai-agents', 'AI Agents')).toBe('chip')
    expect(planetIcon('meme-token', 'Meme')).toBe('frog')
    expect(planetIcon('dog-themed-coins', 'Dog-Themed')).toBe('dog')
    expect(planetIcon('cat-themed-coins', 'Cat-Themed')).toBe('cat')
    expect(planetIcon('gaming', 'Gaming (GameFi)')).toBe('gamepad')
    expect(planetIcon('depin', 'DePIN')).toBe('antenna')
    expect(planetIcon('real-world-assets-rwa', 'Real World Assets (RWA)')).toBe('building')
    expect(planetIcon('zk', 'Zero Knowledge (ZK)')).toBeNull()
  })

  it('a small system: the planet with its moons, labelled for screen readers', async () => {
    const s = await render(<OrbitSystem id="meme-token" name="Meme" moons={COINS} height={110} />)
    expect(s.getByLabelText('Meme: 4 moons, WIF, BONK, POPCAT, MEW')).toBeTruthy()
  })
})

describe('count-up and stagger', () => {
  it('counts up to the value; screen readers get the final number', async () => {
    const s = await render(<CountUp value={1234.5} format={(n) => `$${n.toFixed(2)}`} ms={50} />)
    expect(s.getByLabelText('$1234.50')).toBeTruthy()
    await waitFor(() => expect(s.getByText('$1234.50')).toBeTruthy())
  })

  it('shows the final value at once with reduce motion', async () => {
    setMotionOverride(false)
    const s = await render(<CountUp value={42} format={(n) => n.toFixed(0)} />)
    expect(s.getByText('42')).toBeTruthy()
  })

  it('stagger renders its children', async () => {
    const s = await render(
      <Stagger index={3}>
        <Text>card</Text>
      </Stagger>,
    )
    expect(s.getByText('card')).toBeTruthy()
  })
})

describe('vault page transition', () => {
  const value = (v: unknown) => (v as { __getValue(): number }).__getValue()
  const screen = { width: 400, height: 800 }

  it('slides the new screen up from the bottom, with no dimming overlay over the space background', () => {
    const progress = new Animated.Value(0)
    const style = vaultInterpolator({
      current: { progress },
      layouts: { screen },
      closing: new Animated.Value(0),
      swiping: new Animated.Value(0),
      inverted: new Animated.Value(1),
      index: 1,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
    } as never)
    const t = (style.cardStyle as { transform: Record<string, unknown>[] }).transform
    expect(value(t[0]!.translateY)).toBe(800)
    expect(style.overlayStyle).toBeUndefined()
    progress.setValue(1)
    expect(value(t[0]!.translateY)).toBe(0)
  })

  it('scales the screen below to 0.94, rounds its corners and fades it out as the next one arrives', () => {
    const next = new Animated.Value(1)
    const style = vaultInterpolator({
      current: { progress: new Animated.Value(1) },
      next: { progress: next },
      layouts: { screen },
      closing: new Animated.Value(0),
      swiping: new Animated.Value(0),
      inverted: new Animated.Value(1),
      index: 0,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
    } as never)
    const card = style.cardStyle as { transform: Record<string, unknown>[]; borderRadius: unknown; opacity: unknown }
    expect(value(card.transform[1]!.scale)).toBeCloseTo(0.94)
    // Cards are see-through over the shared background: the one below must not show through the new one.
    expect(value(card.opacity)).toBe(0)
    next.setValue(0)
    expect(value(card.opacity)).toBe(1)
    next.setValue(1)
    expect(value(card.borderRadius)).toBe(28)
    expect(vaultSpec.open.animation).toBe('spring')
  })

  it('reduce motion: a cross-fade, the screen below out as the new one comes in', () => {
    const progress = new Animated.Value(0.25)
    const next = new Animated.Value(0.25)
    const base = {
      layouts: { screen },
      closing: new Animated.Value(0),
      swiping: new Animated.Value(0),
      inverted: new Animated.Value(1),
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
    }
    const top = fadeInterpolator({ ...base, current: { progress }, index: 1 } as never)
    const under = fadeInterpolator({
      ...base,
      current: { progress: new Animated.Value(1) },
      next: { progress: next },
      index: 0,
    } as never)
    expect(value((top.cardStyle as { opacity: unknown }).opacity)).toBeCloseTo(0.25)
    expect(value((under.cardStyle as { opacity: unknown }).opacity)).toBeCloseTo(0.75)
    expect(fadeSpec.open.animation).toBe('timing')
  })
})
