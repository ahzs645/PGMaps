import { expect, it } from 'vitest'
import { MAP_APPS } from '@/lib/mapApps/catalogue'
import { readDataset } from '../src/maps/datasets'

// Opt in only. Read the real published inputs sequentially, including gzipped data, never in CI.
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'reads each published map source',
  async () => {
    for (const { id } of MAP_APPS) {
      if (id === 'parcelmap') continue // native vector source opens its own PMTiles archive
      const c = new AbortController()
      const timer = setTimeout(() => c.abort(), 45000)
      try {
        const { places, note } = await readDataset(id, c.signal)
        console.log(id, places.length, note?.slice(0, 48) ?? '')
        expect.soft(places.length, id).toBeGreaterThan(0)
        expect
          .soft(
            places.every((p) => typeof p.title === 'string' && p.detail.every((d) => typeof d === 'string')),
            id + ' labels',
          )
          .toBe(true)
        if (id !== 'projects')
          expect
            .soft(
              places.some((p) => !!p.geometry),
              id,
            )
            .toBe(true)
        if (id === 'explorer') expect.soft(note).toBeUndefined()
      } catch (e) {
        console.warn(id, String(e).slice(0, 180))
        expect.soft(false, id).toBe(true)
      } finally {
        clearTimeout(timer)
      }
    }
  },
  300000,
)
