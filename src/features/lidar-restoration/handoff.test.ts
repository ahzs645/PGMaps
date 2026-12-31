import { describe, expect, it, vi } from 'vitest'
import { passTerrainFile, pendingTerrainFile, releaseTerrainFile } from './handoff'

describe('local ground transfer', () => {
  it('supports a render retry and releases only the file received by the route', () => {
    const first = new File(['a'], 'terrain.tif')
    const next = new File(['b'], 'terrain.tif')
    passTerrainFile(first)
    expect(pendingTerrainFile()).toBe(first)
    expect(pendingTerrainFile()).toBe(first)
    passTerrainFile(next)
    releaseTerrainFile(first)
    expect(pendingTerrainFile()).toBe(next)
    releaseTerrainFile(next)
    expect(pendingTerrainFile()).toBeNull()
  })
  it('expires an abandoned transfer', () => {
    vi.useFakeTimers()
    try {
      passTerrainFile(new File([], 'terrain.tif'))
      vi.advanceTimersByTime(60_000)
      expect(pendingTerrainFile()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
