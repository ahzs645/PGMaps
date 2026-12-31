import { describe, expect, it } from 'vitest'
import { pointInRings } from '@/lib/geo/pointInRing'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { ARCHIVE_SOURCE, checkArchive, type ArchiveFrame, type BuildingArchive } from '.'
import { buildingArchiveRead, noBuildingArchive } from './state/archive'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const raw: BuildingArchive = corridorJson('city-8km/history/odb-v3.json')
const frame: ArchiveFrame = { origin: [-122.746, 53.916], bounds: [-4000, -4000, 4000, 4000] }

describe('Statistics Canada downtown building archive', () => {
  it('preserves the dated City outline edition, its holes and its own reported heights', () => {
    const archive = checkArchive(raw, frame)
    expect(archive.edition).toEqual('ODB v3')
    expect(archive.published).toEqual('2025-04-15')
    expect(archive.downloaded).toEqual('2024-12-04')
    expect(archive.downloaded).toEqual(ARCHIVE_SOURCE.downloaded)
    expect(archive.buildings).toHaveLength(12106)
    expect(archive.buildings.filter((b) => b.height === null)).toHaveLength(193)
    expect(archive.buildings.some((b) => b.rings.length > 1)).toBe(true)
    expect(archive.buildings.every((b) => pointInRings(...b.at, b.rings))).toBe(true)
    // A control near the centre checks the registration to the current metre grid.
    expect(archive.buildings.find((b) => b.id === 857500)).toMatchObject({
      at: [41.4, 351.1],
      height: 7.593,
      area: 1385.7,
    })
  })
  it('rejects mismatched frames, private fields, present-day additions and malformed geometry', () => {
    const first = raw.buildings[0]
    expect(() => checkArchive({ ...raw, origin: [0, 0] }, frame)).toThrow(/frame/)
    expect(() => checkArchive({ ...raw, downloaded: '2015-01-01' }, frame)).toThrow()
    for (const change of [
      { year: 2020 },
      { zone: 'Z' },
      { address: 'not part of this edition' },
      { height: -1 },
      { ground: 580 },
      { rings: [[[0, 0]]] },
    ]) {
      expect(() => checkArchive({ ...raw, buildings: [{ ...first, ...change }] }, frame)).toThrow()
    }
    expect(() => checkArchive({ ...raw, buildings: [first, first] }, frame)).toThrow(/repeats/)
    expect(() => checkArchive({ ...raw, buildings: [first] }, frame)).toThrow(/incomplete/)
  })
  it('keeps the archive optional and shares a checked read for identical requests', async () => {
    const reads: string[] = []
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(url: string) => {
          reads.push(url)
          return raw as T
        },
      },
    })
    try {
      registry.get(noBuildingArchive)
      expect(reads).toEqual([])
      const read = buildingArchiveRead({ url: 'edition', ...frame })
      expect(buildingArchiveRead({ url: 'edition', ...frame })).toBe(read)
      expect((await settledValue(registry, read)).buildings).toHaveLength(12106)
      expect(reads).toEqual(['edition'])
    } finally {
      registry.dispose()
    }
  })
  it('reports a missing historical file without replacing it with contemporary data', async () => {
    const registry = testRegistry({
      dataFiles: {
        json: async () => {
          throw Error('Archive unavailable')
        },
      },
    })
    try {
      await expect(settledValue(registry, buildingArchiveRead({ url: 'missing', ...frame }))).rejects.toThrow(
        'Archive unavailable',
      )
    } finally {
      registry.dispose()
    }
  })
})
