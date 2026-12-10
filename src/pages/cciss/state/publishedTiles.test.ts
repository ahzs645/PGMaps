import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { publishedTilesAskAtom, publishedTilesCheckAtom, publishedTilesUrl } from './publishedTiles'

describe('the published tiles check', () => {
  it('asks nothing while no tiles are shown', async () => {
    const asked: string[] = []
    const registry = testRegistry({ fetch: async (url) => (asked.push(url), { ok: true }) })
    expect(await settledValue(registry, publishedTilesCheckAtom)).toBeNull()
    expect(asked).toEqual([])
  })

  it('answers with the ask it checked; a missing set and a failed request read as not published', async () => {
    const registry = testRegistry({
      fetch: async (url) => {
        if (url === publishedTilesUrl('a')) return { ok: true }
        if (url === publishedTilesUrl('b')) return { ok: false, status: 404 }
        throw new TypeError('Failed to fetch')
      },
    })
    const release = registry.mount(publishedTilesCheckAtom)
    registry.set(publishedTilesAskAtom, { tileId: 'a', attempt: 0 })
    expect(await settledValue(registry, publishedTilesCheckAtom)).toEqual({ tileId: 'a', attempt: 0, available: true })
    registry.set(publishedTilesAskAtom, { tileId: 'b', attempt: 0 })
    expect(await settledValue(registry, publishedTilesCheckAtom)).toEqual({ tileId: 'b', attempt: 0, available: false })
    registry.set(publishedTilesAskAtom, { tileId: 'c', attempt: 0 })
    expect(await settledValue(registry, publishedTilesCheckAtom)).toEqual({ tileId: 'c', attempt: 0, available: false })
    release()
  })

  it('aborts the superseded check at once, and an equal ask starts nothing', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      fetch: (_url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
          setTimeout(() => resolve({ ok: true }), 10)
        })
      },
    })
    const release = registry.mount(publishedTilesCheckAtom)
    registry.set(publishedTilesAskAtom, { tileId: 'a', attempt: 0 })
    registry.set(publishedTilesAskAtom, { tileId: 'a', attempt: 0 })
    expect(signals.length).toBe(1)
    registry.set(publishedTilesAskAtom, { tileId: 'a', attempt: 1 })
    expect(signals[0].aborted).toBe(true)
    expect(await settledValue(registry, publishedTilesCheckAtom)).toEqual({ tileId: 'a', attempt: 1, available: true })
    registry.set(publishedTilesAskAtom, null)
    expect(signals.every((s) => s.aborted || s === signals[1])).toBe(true)
    release()
  })
})
