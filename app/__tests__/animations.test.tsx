import * as Haptics from 'expo-haptics'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Animated, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BadgeReveal, basketLabel, CoinFlight } from '@/components/celebrate'
import { CountUp, Stagger } from '@/components/motion'
import { setMotionOverride } from '@/lib/motion-flag'
import { vaultInterpolator, vaultSpec } from '@/lib/transitions'

const COINS = [{ symbol: 'WIF' }, { symbol: 'BONK' }, { symbol: 'POPCAT' }, { symbol: 'MEW' }]
const layout = { nativeEvent: { layout: { width: 360, height: 400, x: 0, y: 0 } } }

beforeEach(() => setMotionOverride(true))
afterEach(async () => {
  await cleanup()
  setMotionOverride(false)
  vi.clearAllMocks()
})

describe('coins into the basket', () => {
  it('flies every coin in with a haptic tick each, a thud at the end, then confetti and the label', async () => {
    const s = await render(<CoinFlight coins={COINS} label="4 coins are in your AI basket" />)
    await fireEvent(s.getByTestId('coin-flight'), 'layout', layout)
    await waitFor(() => expect(s.getByText('4 coins are in your AI basket')).toBeTruthy())
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(4)
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium)
    expect(s.getByTestId('confetti')).toBeTruthy()
    expect(s.getAllByLabelText(/^(WIF|BONK|POPCAT|MEW) coin$/)).toHaveLength(4)
  })

  it('cash out: the coins fly out into a USDC coin', async () => {
    const s = await render(<CoinFlight direction="out" coins={COINS.slice(0, 2)} label="5.00 demo USDC" />)
    await fireEvent(s.getByTestId('coin-flight'), 'layout', layout)
    await waitFor(() => expect(s.getByText('5.00 demo USDC')).toBeTruthy())
    expect(s.getByLabelText('USDC coin')).toBeTruthy()
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2)
  })

  it('reduce motion: the end state at once, no flights, ticks or confetti', async () => {
    setMotionOverride(false)
    const s = await render(<CoinFlight coins={COINS} label="4 coins are in your AI basket" />)
    await fireEvent(s.getByTestId('coin-flight'), 'layout', layout)
    expect(s.getByText('4 coins are in your AI basket')).toBeTruthy()
    expect(s.getByLabelText('Coins: WIF, BONK, POPCAT, MEW')).toBeTruthy()
    expect(Haptics.selectionAsync).not.toHaveBeenCalled()
    expect(s.queryByTestId('confetti')).toBeNull()
  })
})

it('labels the basket in plain English', () => {
  expect(basketLabel(4, 'AI')).toBe('4 coins are in your AI basket')
  expect(basketLabel(1)).toBe('1 coin is in your basket')
})

describe('badge reveal', () => {
  it('unlocks each coin with a tick, and shows coins left out locked with their reason', async () => {
    const s = await render(
      <BadgeReveal
        coins={COINS.map((c) => ({ ...c, caption: '25%' }))}
        locked={[{ symbol: 'TRUMP', reason: 'Many coins are still locked.' }]}
      />,
    )
    expect(s.getAllByLabelText(/ unlocked$/)).toHaveLength(4)
    expect(s.getAllByText('25%')).toHaveLength(4)
    expect(s.getByLabelText('TRUMP locked: Many coins are still locked.')).toBeTruthy()
    expect(s.getByLabelText('Locked')).toBeTruthy()
    await waitFor(() => expect(Haptics.selectionAsync).toHaveBeenCalledTimes(4))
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

  it('slides the new screen up from the bottom and dims what is under it', () => {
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
    expect(value((style.overlayStyle as { opacity: unknown }).opacity)).toBe(0)
    progress.setValue(1)
    expect(value(t[0]!.translateY)).toBe(0)
    expect(value((style.overlayStyle as { opacity: unknown }).opacity)).toBeCloseTo(0.6)
  })

  it('scales the screen below to 0.94 and rounds its corners as the next one arrives', () => {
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
    const card = style.cardStyle as { transform: Record<string, unknown>[]; borderRadius: unknown }
    expect(value(card.transform[1]!.scale)).toBeCloseTo(0.94)
    expect(value(card.borderRadius)).toBe(28)
    expect(vaultSpec.open.animation).toBe('spring')
  })
})
