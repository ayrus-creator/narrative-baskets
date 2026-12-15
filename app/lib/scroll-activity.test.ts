import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESUME_MS, isScrolling, scrollSource } from '@/lib/scroll-activity'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('the shared "a list is scrolling" signal', () => {
  it('is on from drag start through the fling, and off RESUME_MS after it stops', () => {
    const a = scrollSource()
    expect(isScrolling()).toBe(false)
    a.onScrollBeginDrag()
    expect(isScrolling()).toBe(true)
    a.onScrollEndDrag()
    // A fling follows the drag: still scrolling, however long it lasts.
    vi.advanceTimersByTime(50)
    a.onMomentumScrollBegin()
    vi.advanceTimersByTime(2_000)
    expect(isScrolling()).toBe(true)
    a.onMomentumScrollEnd()
    vi.advanceTimersByTime(RESUME_MS - 1)
    expect(isScrolling()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(isScrolling()).toBe(false)
    expect(RESUME_MS).toBe(600)
  })

  it('a drag without a fling resumes RESUME_MS after the finger lifts', () => {
    const a = scrollSource()
    a.onScrollBeginDrag()
    a.onScrollEndDrag()
    vi.advanceTimersByTime(RESUME_MS)
    expect(isScrolling()).toBe(false)
  })

  it('stays on while any list scrolls, and a list that goes away lets go', () => {
    const a = scrollSource()
    const b = scrollSource()
    a.onScrollBeginDrag()
    b.onScrollBeginDrag()
    a.onScrollEndDrag()
    vi.advanceTimersByTime(RESUME_MS)
    expect(isScrolling()).toBe(true)
    b.dispose()
    expect(isScrolling()).toBe(false)
  })
})
