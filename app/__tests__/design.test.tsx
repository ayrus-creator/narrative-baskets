import * as Haptics from 'expo-haptics'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChromeCoin, CoinStack } from '@/components/chrome-coin'
import { palette } from '@/components/theme'
import { Button, Card, Segmented } from '@/components/ui'
import { setMotionOverride } from '@/lib/motion-flag'

afterEach(async () => {
  await cleanup()
  setMotionOverride(false)
  vi.clearAllMocks()
})

/** WCAG relative luminance of #rrggbb. */
function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('Crimson Chrome palette', () => {
  it('keeps text and inks legible on the dark surfaces (WCAG AA, 4.5:1)', () => {
    for (const ink of [palette.text, palette.crimsonInk, palette.warm2, palette.gain, palette.loss]) {
      expect(contrast(ink, palette.surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(ink, palette.bg)).toBeGreaterThanOrEqual(4.5)
    }
    // Button label on the crimson gradient's darker end.
    expect(contrast(palette.text, palette.crimson)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('ChromeCoin', () => {
  it('renders a labelled coin, with or without motion', async () => {
    const s = await render(<ChromeCoin symbol="WIF" spin />)
    expect(s.getByLabelText('WIF coin')).toBeTruthy()
    await cleanup()
    setMotionOverride(true)
    const m = await render(<ChromeCoin symbol="BONK" image="https://img/bonk.png" spin size={64} />)
    expect(m.getByLabelText('BONK coin')).toBeTruthy()
  })

  it('stacks up to `max` coins and counts the rest', async () => {
    const s = await render(
      <CoinStack coins={['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((symbol) => ({ symbol }))} max={5} />,
    )
    expect(s.getByLabelText('Coins: A, B, C, D, E, F, G')).toBeTruthy()
    expect(s.getAllByLabelText(/ coin$/)).toHaveLength(5)
    expect(s.getByText('+2')).toBeTruthy()
  })
})

describe('glass controls', () => {
  it('buttons and pressable cards tick a light haptic', async () => {
    const onPress = vi.fn()
    const s = await render(
      <>
        <Button title="Buy" onPress={onPress} />
        <Card onPress={onPress}>
          <Button title="Inner" variant="secondary" onPress={() => undefined} />
        </Card>
      </>,
    )
    await fireEvent.press(s.getByText('Buy'))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light)
  })

  it('disabled buttons do nothing', async () => {
    const onPress = vi.fn()
    const s = await render(<Button title="Buy" onPress={onPress} disabled />)
    await fireEvent.press(s.getByText('Buy'))
    expect(onPress).not.toHaveBeenCalled()
  })

  it('segmented control: selection haptic only on a change', async () => {
    const onChange = vi.fn()
    const s = await render(
      <Segmented
        options={[
          { value: 'a', label: 'One' },
          { value: 'b', label: 'Two' },
        ]}
        value="a"
        onChange={onChange}
      />,
    )
    await fireEvent.press(s.getByText('One'))
    expect(Haptics.selectionAsync).not.toHaveBeenCalled()
    await fireEvent.press(s.getByText('Two'))
    expect(onChange).toHaveBeenLastCalledWith('b')
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1)
    expect(s.getByRole('radio', { selected: true })).toBeTruthy()
  })
})
