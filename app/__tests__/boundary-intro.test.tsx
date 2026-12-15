import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/components/error-boundary'
import { Intro } from '@/components/intro'
import { INTRO_FAILSAFE_MS, FULL_INTRO, introTotalMs, claimIntro, letterRingIndex, resetIntro } from '@/lib/intro'

afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
})

let crash = true
function Boom() {
  if (crash) throw new Error('boom')
  return <Text>All good</Text>
}

describe('error boundary', () => {
  it('shows a friendly retry instead of a blank screen, and Try again remounts the screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    crash = true
    const s = await render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(s.getByText('Something slipped out of orbit')).toBeTruthy()
    crash = false
    await fireEvent.press(s.getByText('Try again'))
    expect(s.getByText('All good')).toBeTruthy()
  })
})

describe('cold-start intro', () => {
  it('plays once per launch, and a failsafe always shows the app', () => {
    resetIntro()
    expect(claimIntro()).toBe(true)
    expect(claimIntro()).toBe(false)
    expect(INTRO_FAILSAFE_MS).toBeGreaterThan(introTotalMs(FULL_INTRO))
  })

  it('each letter of ORBIT becomes a ring coin, spread evenly round the ring', () => {
    expect([0, 1, 2, 3, 4].map((j) => letterRingIndex(j, 10))).toEqual([0, 2, 4, 6, 8])
    expect(new Set([0, 1, 2, 3, 4].map((j) => letterRingIndex(j, 7))).size).toBe(5)
  })

  it('drives the background: the word at once, then (reduce motion) a plain fade with the ring already in place', async () => {
    const values: Record<string, { value: number }> = {}
    function Host() {
      const pose = useSharedValue(0)
      const show = useSharedValue(0)
      const letters = useSharedValue(0)
      const grow = useSharedValue(0)
      const flip = useSharedValue(0)
      const gather = useSharedValue(0)
      const active = useSharedValue(0)
      const fade = useSharedValue(0)
      const [v] = useState(() => ({ pose, show, letters, grow, flip, gather, active }))
      useEffect(() => void Object.assign(values, v), [v])
      return <Intro values={v} appFade={fade} onDone={() => undefined} />
    }
    const qc = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
    const s = await render(
      <QueryClientProvider client={qc}>
        <Host />
      </QueryClientProvider>,
    )
    expect(s.getByLabelText('Orbit. Tap to continue')).toBeTruthy()
    expect(values.active!.value).toBe(1)
    expect([values.pose!.value, values.show!.value]).toEqual([1, 1])
    // The word is the splash's from the first frame (no fade-in), and with reduce motion it keeps the splash's size.
    expect(values.letters!.value).toBe(1)
    expect(values.grow!.value).toBe(0)
  })
})
