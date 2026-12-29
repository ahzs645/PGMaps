import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import type { FloodBasinCollection } from '../floodData'
import { bcerReadAtom, bcerWellsAtom } from './bcer'
import { floodModeAtom, floodReadAtom, floodShownAtom } from './flood'
import { miscTabAtom, pgDataReadsAtom, type PgDataReads } from './reads'
import { transitAssignmentsAtom, transitRoutesAtom } from './transit'

const basins: FloodBasinCollection = { type: 'FeatureCollection', features: [] }

const station = (id: string) => ({
  attributes: { Station_ID: id, Station_Name: id, LATITUDE: 54, LONGITUDE: -122, Return_Period: '=2-5Y' },
})

function reads(overrides: Partial<PgDataReads> = {}): PgDataReads {
  return {
    url: (path) => `https://data.test${path}`,
    json: () => Promise.reject(Error('no json in this test')),
    floodBasins: async () => basins,
    rfcRoot: 'https://rfc.test',
    ...overrides,
  }
}

const tick = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms))

describe('the flood read', () => {
  it('reads nothing while its tab is closed', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        return { ok: true, json: async () => ({ features: [] }) }
      },
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    registry.set(miscTabAtom, 'water')
    expect(await settledValue(registry, floodReadAtom)).toBe(false)
    expect(asked).toEqual([])
  })

  it('reads the chosen layer with the registry’s fetch and keeps what it found', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        return { ok: true, json: async () => ({ features: [station('08JC001')] }) }
      },
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    registry.set(miscTabAtom, 'flood')
    expect(await settledValue(registry, floodReadAtom)).toBe(true)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatch(/^https:\/\/rfc\.test\/StationInformation\//)
    const shown = registry.get(floodShownAtom)
    expect(shown.stations.map((s) => s.properties.id)).toEqual(['08JC001'])
    expect(shown.stations[0].properties.riskScore).toBe(2)
    expect(shown.basins).toBe(basins)
  })

  it('aborts the earlier layer’s read when the layer changes, keeping the last stations meanwhile', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      fetch: (url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
          setTimeout(
            () => resolve({ ok: true, json: async () => ({ features: [station(url.includes('CLM') ? 'C1' : 'A1')] }) }),
            5,
          )
        })
      },
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    registry.set(miscTabAtom, 'flood')
    await settledValue(registry, floodReadAtom)
    expect(registry.get(floodShownAtom).stations[0].properties.id).toBe('A1')
    const release = registry.mount(floodReadAtom)
    registry.set(floodModeAtom, 'coffee')
    await tick()
    // The coffee read is going; the current stations stay shown.
    expect(registry.get(floodShownAtom).stations[0].properties.id).toBe('A1')
    registry.set(floodModeAtom, 'clever')
    const result = await settled(registry, floodReadAtom)
    expect(result._tag).toBe('Success')
    expect(signals).toHaveLength(3)
    expect(signals[1].aborted).toBe(true)
    expect(signals[2].aborted).toBe(false)
    expect(registry.get(floodShownAtom).stations[0].properties.id).toBe('clever-C1')
    release()
  })

  it('reports a failure by its message and keeps the last stations', async () => {
    let fail = false
    const registry = testRegistry({
      fetch: async () =>
        fail ? { ok: false, status: 503 } : { ok: true, json: async () => ({ features: [station('A1')] }) },
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    registry.set(miscTabAtom, 'flood')
    await settledValue(registry, floodReadAtom)
    fail = true
    registry.set(floodModeAtom, 'clever')
    await expect(settledValue(registry, floodReadAtom)).rejects.toThrow('BC RFC request failed: 503')
    expect(registry.get(floodShownAtom).stations[0].properties.id).toBe('A1')
  })
})

describe('the BCER read', () => {
  const search = [
    { waNum: 1, wellName: 'A', surfLat: 57, surfLon: -121, orientation: 'HORZ', gasProd3Yr: 1, gasProd5Yr: 9 },
    { waNum: 2, wellName: 'B', surfLat: null, surfLon: null, orientation: 'VERT', gasProd3Yr: 0, gasProd5Yr: 0 },
  ]

  it('reads the wells once, when the tab first opens', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      initialValues: [
        [
          pgDataReadsAtom,
          reads({
            json: async <T>(path: string) => {
              asked.push(path)
              if (path.endsWith('search.json.gz')) return search as T
              throw Error('optional file missing')
            },
          }),
        ],
      ],
    })
    expect(await settledValue(registry, bcerReadAtom)).toBe(false)
    expect(asked).toEqual([])
    registry.set(miscTabAtom, 'bcer')
    expect(await settledValue(registry, bcerReadAtom)).toBe(true)
    const kept = registry.get(bcerWellsAtom)
    expect(kept?.wells.map((well) => well.properties.waNum)).toEqual([1])
    expect(kept?.wells[0].properties.orientation).toBe('horizontal')
    expect(kept?.dashboard).toBeNull()
    expect(asked).toHaveLength(3)
    registry.set(miscTabAtom, 'flood')
    registry.set(miscTabAtom, 'bcer')
    expect(await settledValue(registry, bcerReadAtom)).toBe(false)
    expect(asked).toHaveLength(3)
  })

  it('interrupts a read still going when the tab closes, and reads again when it opens', async () => {
    const signals: (AbortSignal | undefined)[] = []
    const registry = testRegistry({
      initialValues: [
        [
          pgDataReadsAtom,
          reads({
            json: <T>(path: string, signal?: AbortSignal) => {
              if (path.endsWith('search.json.gz')) signals.push(signal)
              return new Promise<T>((resolve, reject) => {
                signal?.addEventListener('abort', () => reject(signal.reason))
                setTimeout(() => resolve((path.endsWith('search.json.gz') ? search : null) as T), 5)
              })
            },
          }),
        ],
      ],
    })
    const release = registry.mount(bcerReadAtom)
    registry.set(miscTabAtom, 'bcer')
    await tick()
    registry.set(miscTabAtom, 'water')
    expect(signals[0]?.aborted).toBe(true)
    expect(registry.get(bcerWellsAtom)).toBeNull()
    registry.set(miscTabAtom, 'bcer')
    expect(await settledValue(registry, bcerReadAtom)).toBe(true)
    expect(signals).toHaveLength(2)
    release()
  })
})

describe('the transit routes read', () => {
  it('reads the routes file at the deploy’s address', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        return { ok: true, json: async () => ({ type: 'FeatureCollection', features: [] }) }
      },
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    const routes = await settledValue(registry, transitRoutesAtom)
    expect(routes.features).toEqual([])
    expect(asked).toEqual(['https://data.test/data/transit/prince_george_gtfs_routes.geojson'])
  })

  it('names the status of a failed read', async () => {
    const registry = testRegistry({
      fetch: async () => ({ ok: false, status: 404 }),
      initialValues: [[pgDataReadsAtom, reads()]],
    })
    await expect(settledValue(registry, transitRoutesAtom)).rejects.toThrow('Failed to fetch transit routes: 404')
  })
})

it('loads stop assignments independently through the data files service', async () => {
  const feed = { type: 'FeatureCollection', features: [] }
  const asked: string[] = []
  const registry = testRegistry({
    dataFiles: {
      json: async <T>(path: string, signal?: AbortSignal) => {
        asked.push(path)
        expect(signal?.aborted).toBe(false)
        return feed as T
      },
    },
  })
  expect(await settledValue(registry, transitAssignmentsAtom)).toBe(feed)
  expect(asked).toEqual(['/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson'])
})
