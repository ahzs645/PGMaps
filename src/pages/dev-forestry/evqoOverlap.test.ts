import { describe, expect, it } from 'vitest'
import type { BcSensitivityUnit } from './bcVisualInventory'
import {
  blockEvqoRow,
  blockEvqoRows,
  evqoReadAreas,
  evqoRowCounts,
  readEvqoAreas,
  sortBlockEvqoRows,
  type OverlapBlock,
} from './evqoOverlap'
import type { VisualQualityClassId } from './vqo'

// Made-up shapes near Prince George: a degree box of `w` × `h` hundredths from a corner.
const box = (lng: number, lat: number, w = 0.01, h = 0.01): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [lng, lat],
      [lng + w, lat],
      [lng + w, lat + h],
      [lng, lat + h],
      [lng, lat],
    ],
  ],
})

const block = (id: string, lng: number, lat: number, w?: number): OverlapBlock => ({
  id,
  name: id,
  geometry: box(lng, lat, w),
})

const unit = (id: string, objectiveId: VisualQualityClassId | null, geometry: GeoJSON.Polygon): BcSensitivityUnit => ({
  id,
  polygonNumber: id,
  name: `VLI ${id}`,
  objectiveId,
  recommendedId: null,
  vac: null,
  vsc: null,
  scenicArea: false,
  rationale: null,
  geometry,
})

describe('blockEvqoRow', () => {
  it('measures the share of a block under each objective, the most important first', () => {
    // A block 0.01° wide: its west half on Modification, its east half on Retention.
    const row = blockEvqoRow(
      block('A', -122.5, 53.9),
      [unit('1', 'modification', box(-122.6, 53.8, 0.105, 0.2)), unit('2', 'retention', box(-122.495, 53.8, 0.2, 0.2))],
      'read',
    )
    expect(row.shares.map((share) => share.classId)).toEqual(['retention', 'modification'])
    expect(row.shares[0].percent).toBeCloseTo(50, 0)
    expect(row.shares[1].percent).toBeCloseTo(50, 0)
    expect(row.establishedPercent).toBeCloseTo(100, 0)
    expect(row.topClassId).toBe('retention')
    expect(row.shares[0].polygonNumbers).toEqual(['2'])
    // Named by unit too, so the reviewer can adopt the unit the block lies on.
    expect(row.shares.map((share) => share.unitIds)).toEqual([['2'], ['1']])
  })

  it('ignores units with no established objective and slivers along an edge', () => {
    const row = blockEvqoRow(
      block('B', -122.5, 53.9),
      [
        unit('3', null, box(-122.6, 53.8, 0.2, 0.2)),
        // Overlaps the block's east edge by a millionth of a degree: two boundaries meeting.
        unit('4', 'preservation', box(-122.490001, 53.8, 0.2, 0.2)),
      ],
      'read',
    )
    expect(row.shares).toEqual([])
    expect(row.topClassId).toBeNull()
    expect(row.establishedPercent).toBe(0)
  })

  it('states a block whose read failed as not read, never as on no objective', () => {
    const row = blockEvqoRow(block('C', -122.5, 53.9), [], 'not-read', 'DataBC answered 503')
    expect(row.status).toBe('not-read')
    expect(row.error).toBe('DataBC answered 503')
    expect(row.blockHa).toBeGreaterThan(0)
  })
})

describe('evqoReadAreas', () => {
  it('reads nearby blocks together and far ones apart, each read covering its blocks whole', () => {
    const areas = evqoReadAreas([
      block('near-1', -122.51, 53.91),
      block('near-2', -122.53, 53.93, 0.05),
      block('far', -121.4, 55.0),
    ])
    expect(areas.map((area) => area.blockIds)).toEqual([['near-1', 'near-2'], ['far']])
    const [west, south, east, north] = areas[0].bounds
    expect([west, south]).toEqual([-122.53, 53.91])
    expect(east).toBeCloseTo(-122.48, 6)
    expect(north).toBeCloseTo(53.94, 6)
  })
})

describe('readEvqoAreas and blockEvqoRows', () => {
  it('keeps a failed read with its error and marks a truncated one incomplete', async () => {
    const blocks = [block('ok', -122.5, 53.9), block('cut', -121.5, 54.5), block('failed', -120.5, 55)]
    const outcomes = await readEvqoAreas(evqoReadAreas(blocks), async (bounds) => {
      if (bounds[0] > -121) throw new Error('DataBC answered 503')
      return {
        units: [unit('9', 'partial-retention', box(-122.6, 53.8, 0.2, 0.2))],
        truncated: bounds[0] > -122,
      }
    })
    const rows = blockEvqoRows(blocks, outcomes)
    expect(rows.map((row) => row.status)).toEqual(['read', 'incomplete', 'not-read'])
    expect(rows[0].topClassId).toBe('partial-retention')
    expect(rows[2].error).toBe('DataBC answered 503')
  })
})

describe('sortBlockEvqoRows', () => {
  const row = (name: string, topClassId: VisualQualityClassId | null, top: number, established = top) => ({
    blockId: name,
    name,
    blockHa: 10,
    status: 'read' as const,
    shares: [],
    establishedPercent: established,
    topClassId,
    topPercent: top,
  })
  const rows = [
    row('M big', 'modification', 90),
    row('R small', 'retention', 5, 95),
    row('none', null, 0),
    { ...row('lost', null, 0), status: 'not-read' as const },
    row('R big', 'retention', 60),
    row('P tiny', 'preservation', 1),
  ]
  const names = (sort: Parameters<typeof sortBlockEvqoRows>[1]) => sortBlockEvqoRows(rows, sort).map((r) => r.name)

  it('by objective puts the most important first, ties by name, unread last', () => {
    expect(names('objective')).toEqual(['P tiny', 'R big', 'R small', 'M big', 'none', 'lost'])
  })

  it('by overlap puts the largest share under any objective first', () => {
    expect(names('share')).toEqual(['R small', 'M big', 'R big', 'P tiny', 'none', 'lost'])
  })

  it('by both sorts by objective, then by the share under it', () => {
    expect(names('both')).toEqual(['P tiny', 'R big', 'R small', 'M big', 'none', 'lost'])
  })

  it('counts blocks by their most important objective', () => {
    expect(evqoRowCounts(rows)).toEqual({
      byClass: { preservation: 1, retention: 2, modification: 1 },
      none: 1,
      notRead: 1,
      incomplete: 0,
    })
  })
})
