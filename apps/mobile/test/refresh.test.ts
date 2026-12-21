import { it, expect, vi } from 'vitest'
import { beginPreview, endPreview, previewing, subscribePreview } from '../src/dev/preview'
import { checkSummary, downloadStatus } from '../src/offline/progress'

it('leaves startup to the framework, absorbs short updates and clears a stale indicator', () => {
  vi.useFakeTimers()
  expect(beginPreview()).toBe(false)
  const f = vi.fn()
  const off = subscribePreview(f)
  try {
    expect(beginPreview()).toBe(true)
    vi.advanceTimersByTime(100)
    endPreview()
    expect(f).not.toHaveBeenCalled()
    beginPreview()
    vi.advanceTimersByTime(230)
    expect(previewing()).toBe(true)
    endPreview()
    expect(previewing()).toBe(false)
    beginPreview()
    vi.advanceTimersByTime(16000)
    expect(previewing()).toBe(false)
  } finally {
    off()
    endPreview()
    vi.useRealTimers()
  }
})
it('distinguishes saving, tile progress, finalization, updates and incomplete checks', () => {
  expect(downloadStatus({ done: 0, total: 0, bytes: 0 }).fraction).toBeUndefined()
  expect(downloadStatus({ done: 4, total: 8, bytes: 120 }).fraction).toBe(0.5)
  expect(downloadStatus({ done: 8, total: 8, bytes: 350 }).title).toMatch(/Finishing/)
  const c = { at: 1000, changed: false, failed: false, detail: '', label: 'Checked versions match' }
  expect(checkSummary([c])).toContain('No changes')
  expect(checkSummary([c, { ...c, changed: true }, { ...c, failed: true }, undefined])).toContain(
    '1 update · 2 unverified',
  )
})
