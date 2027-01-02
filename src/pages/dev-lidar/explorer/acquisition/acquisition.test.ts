import { describe, expect, it } from 'vitest'
import { cellCenter, FORMAT, parseAcquisition, type Acquisition } from './acquisition'
import { acquisitionExample } from './example'
import {
  acquisitionBox,
  firstOcclusion,
  MAX_FACES,
  occlusionGeometry,
  occlusionItems,
  openFaces,
  pathLength,
  SCANNER,
  scannerGeometry,
  scannerItems,
  type OcclusionOptions,
} from './scene'

const header = { format: FORMAT, source: 'survey', title: 'Survey', frame: 'UTM, east north up in metres' }
const station = { id: 'A', quality: 'measured', xyz: [500000, 5970000, 713.5], time: 0 }
const route = {
  id: 'B',
  quality: 'estimated',
  samples: [
    [500000, 5970000, 714, 50],
    [500003, 5970004, 714, 57],
  ],
}
const cells = [
  { index: [1, 1, 0], state: 'hit', hits: 5, misses: 4, blocked: 1, fraction: 0.1 },
  { index: [0, 1, 0], state: 'empty', hits: 0, misses: 4, blocked: 0, fraction: 0 },
  { index: [-1, 1, 0], state: 'occluded', hits: 0, misses: 0, blocked: 3, fraction: 1 },
  { index: [0, 0, 0], state: 'unobserved', hits: 0, misses: 0, blocked: 0 },
]
const occlusion = { origin: [500000, 5970000, 712], size: 0.125, cells }
const all = { ...header, stations: [station], paths: [route], occlusion }
const data = parseAcquisition(all)
const grid = data.occlusion!
/** Moves the fixture's projected coordinates to a plot's local metres. */
const SHIFT: [number, number, number] = [-500000, -5970000, -712]
const ALL: OcclusionOptions = { colour: 'state', hidden: [], range: null }
const draw = (d: Acquisition, options = SCANNER, shift = SHIFT) => {
  const items = scannerItems(d, options)
  return { items, geometry: scannerGeometry(items, shift, 50) }
}

describe('scanner acquisition JSON', () => {
  it('keeps the downloadable teaching scene explicitly synthetic on import', () => {
    const demo = acquisitionExample()
    expect(demo.source).toBe('synthetic')
    const roundtrip = parseAcquisition(JSON.parse(JSON.stringify(demo)))
    expect(roundtrip).toEqual(demo)
    const { totals } = occlusionItems(roundtrip.occlusion!, ALL)
    expect(Object.values(totals).every((n) => n > 0)).toBe(true)
    const { geometry } = draw(roundtrip, SCANNER, [0, 0, 0])
    for (const part of [geometry.points!, geometry.lines!, geometry.triangles!]) {
      expect(part.positions.every(Number.isFinite)).toBe(true)
      expect(part.colors).toHaveLength(part.positions.length)
    }
    expect(geometry.lines!.positions.length % 6).toBe(0)
  })
  it('accepts each product alone without inventing the others', () => {
    for (const product of [{ stations: [station] }, { paths: [route] }, { occlusion }]) {
      const d = parseAcquisition({ ...header, ...product })
      expect(acquisitionBox(d).every(Number.isFinite)).toBe(true)
      expect(scannerItems(d, SCANNER).count).toBe('stations' in product ? 1 : 'paths' in product ? 2 : 0)
      expect(!!d.occlusion).toBe('occlusion' in product)
    }
    expect(data.stations[0].time).toBe(0)
    expect(data.paths[0].quality).toBe('estimated')
    expect(pathLength(data.paths[0].samples)).toBe(5)
  })
  it('rejects bad frame labels, registration, coordinates and unordered samples', () => {
    expect(() => parseAcquisition({})).toThrow(/pgmaps-acquisition-v1/)
    expect(() => parseAcquisition(header)).toThrow(/Include/)
    expect(() => parseAcquisition({ ...all, frame: ' ' })).toThrow(/frame/)
    expect(() => parseAcquisition({ ...all, source: 'claimed' })).toThrow(/source/)
    expect(() => parseAcquisition({ ...all, stations: [{ ...station, id: 'B' }] })).toThrow(/unique/)
    expect(() => parseAcquisition({ ...all, stations: [{ ...station, quality: 'unknown' }] })).toThrow(/quality/)
    expect(() => parseAcquisition({ ...all, stations: [{ ...station, xyz: [2, Infinity, 0] }] })).toThrow(/finite/)
    expect(() => parseAcquisition({ ...all, stations: [{ ...station, time: 1e308 }] })).toThrow(/time range/)
    expect(() => parseAcquisition({ ...all, paths: [{ ...route, samples: route.samples.slice().reverse() }] })).toThrow(
      /increasing/,
    )
    expect(() =>
      parseAcquisition({ ...all, paths: [{ ...route, samples: [route.samples[0], route.samples[0]] }] }),
    ).toThrow(/increasing/)
    expect(() => parseAcquisition({ ...all, paths: [{ ...route, samples: [[1, 2, 3]] }] })).toThrow(/samples/)
  })
  it('rejects duplicate indices, incomplete or contradictory pulse counts and invalid fractions', () => {
    const parse = (changed: Record<string, unknown>) =>
      parseAcquisition({ ...all, occlusion: { ...occlusion, ...changed } })
    expect(() => parse({ size: 0 })).toThrow(/size/)
    expect(() => parse({ cells: [cells[0], cells[0]] })).toThrow(/repeats/)
    expect(() => parse({ cells: [{ ...cells[0], index: [0.5, 0, 1] }] })).toThrow(/integer/)
    for (const hits of [-1, 2.5, Infinity, '12', undefined]) {
      expect(() => parse({ cells: [{ ...cells[0], hits }] })).toThrow(/hits/)
    }
    expect(() => parse({ cells: [{ ...cells[0], state: 'empty' }] })).toThrow(/match/)
    expect(() => parse({ cells: [{ ...cells[3], fraction: 0 }] })).toThrow(/fraction/)
    expect(() => parse({ cells: [{ ...cells[0], fraction: 1.01 }] })).toThrow(/fraction/)
  })
})
describe('occlusion voxels', () => {
  const shown = (options: Partial<OcclusionOptions>) => occlusionItems(grid, { ...ALL, ...options })
  it('places signed cell indices at their metric centres and keeps sub-metre spacing at large northings', () => {
    expect(cellCenter(grid, [-1, 1, 0])).toEqual([499999.9375, 5970000.1875, 712.0625])
    const { geometry, solid, faces } = occlusionGeometry(grid, grid.cells, 'state', SHIFT)
    expect(solid).toBe(true)
    // Four cubes with three faces shared between them.
    expect(faces).toBe(4 * 6 - 2 * 3)
    expect(geometry.triangles!.pickIndices).toHaveLength(faces! * 2)
    expect(new Set(geometry.triangles!.pickIndices)).toEqual(new Set([0, 1, 2, 3]))
    const x = geometry.triangles!.positions.filter((_, i) => i % 3 === 0)
    expect([x.reduce((a, b) => Math.min(a, b)), x.reduce((a, b) => Math.max(a, b))]).toEqual([-0.125, 0.25])
  })
  it('starts with the space the scanner could not see, unless the file has none', () => {
    expect(firstOcclusion(data).hidden).toEqual(['hit', 'empty'])
    expect(firstOcclusion({ ...data, occlusion: { ...grid, cells: grid.cells.slice(0, 2) } }).hidden).toEqual([])
  })
  it('keeps the file totals across filters and never counts a missing fraction as zero', () => {
    const filtered = shown({ range: [0, 0.1], hidden: ['empty'] })
    expect(filtered.cells.map((c) => c.state)).toEqual(['hit'])
    expect(filtered.totals).toEqual({ hit: 1, empty: 1, occluded: 1, unobserved: 1 })
    expect(shown({ hidden: ['empty', 'occluded', 'hit'] }).cells[0].fraction).toBeNull()
    expect(shown({ range: [0, 1] }).cells).toHaveLength(3)
    expect(shown({ range: [0.2, 0.8] }).cells).toHaveLength(0)
    const byClass = occlusionGeometry(grid, grid.cells, 'state', SHIFT).geometry.triangles!
    const byFraction = occlusionGeometry(grid, grid.cells, 'fraction', SHIFT).geometry.triangles!
    expect(byFraction.colors).not.toEqual(byClass.colors)
    expect(byFraction.pickIndices).toEqual(byClass.pickIndices)
  })
  it('draws dots instead of cubes when the open faces are too many or the indices too far apart', () => {
    const cell = (index: [number, number, number]) => ({ ...grid.cells[0], index })
    const apart = Array.from({ length: MAX_FACES / 6 + 1 }, (_, i) => cell([2 * (i % 300), 2 * Math.floor(i / 300), 0]))
    expect(openFaces(apart)).toBe(MAX_FACES + 6)
    const { geometry, solid } = occlusionGeometry(grid, apart, 'state', SHIFT)
    expect(solid).toBe(false)
    expect(geometry.triangles).toBeUndefined()
    expect(geometry.points!.pickIndices).toHaveLength(apart.length)
    const wide = [cell([0, 0, 0]), cell([1e8, 1e8, 1e8])]
    expect(openFaces(wide)).toBeNull()
    expect(occlusionGeometry(grid, wide, 'state', SHIFT).solid).toBe(false)
  })
})
describe('scanner path', () => {
  it('numbers samples before stations and keeps positions when either is hidden', () => {
    const { items, geometry } = draw(data)
    expect(items.count).toBe(3)
    expect(items.domain).toEqual([50, 57])
    expect([...geometry.points!.positions]).toEqual([0, 0, 2, 3, 4, 2])
    expect([...geometry.lines!.pickIndices!]).toEqual([0])
    expect(new Set(geometry.triangles!.pickIndices)).toEqual(new Set([2]))
    // The top of the tripod is the station.
    const z = geometry.triangles!.positions.filter((_, i) => i % 3 === 2)
    expect(z.reduce((a, b) => Math.max(a, b))).toBe(1.5)
    const noPath = draw(data, { ...SCANNER, showPath: false })
    expect(noPath.geometry.points).toBeUndefined()
    expect(noPath.geometry.triangles!.positions).toEqual(geometry.triangles!.positions)
    expect(new Set(noPath.geometry.triangles!.pickIndices)).toEqual(new Set([0]))
    const noStations = draw(data, { ...SCANNER, showStations: false })
    expect(noStations.geometry.points!.positions).toEqual(geometry.points!.positions)
    expect(noStations.geometry.triangles).toBeUndefined()
  })
  it('uses the file times of separate paths and never joins their endpoints', () => {
    const survey = parseAcquisition({
      ...all,
      paths: [
        route,
        {
          ...route,
          id: 'Hidden',
          samples: [
            [1, 2, 3, -3000],
            [1, 2, 4, 5000],
          ],
        },
        {
          id: 'Return',
          quality: 'measured',
          samples: [
            [500000, 5970001, 714, -85],
            [500001, 5970001, 714, 50],
            [500002, 5970001, 714, 82],
          ],
        },
      ],
    })
    const options = { ...SCANNER, showStations: false, paths: [0, 2], active: 2 }
    const { items, geometry } = draw(survey, options)
    const { positions, colors } = geometry.points!
    expect(items.domain).toEqual([-85, 82])
    expect(items.tracks.map((t) => [t.index, t.offset])).toEqual([
      [0, 0],
      [2, 2],
    ])
    expect(items.count).toBe(5)
    expect([...geometry.lines!.pickIndices!]).toEqual([0, 2, 3])
    expect(positions[7] - positions[1]).toBe(1)
    // Samples at the same file time share a colour whichever path they are on.
    expect(colors.slice(0, 3)).toEqual(colors.slice(9, 12))
    expect(colors.slice(0, 3)).not.toEqual(colors.slice(6, 9))
    expect(items.trackAt(1)?.path.id).toBe('B')
    expect(items.trackAt(2)?.path.id).toBe('Return')
    expect(items.trackAt(5)).toBeUndefined()
    const one = scannerItems(survey, { ...options, paths: [2] })
    expect(one.domain).toEqual([-85, 82])
    expect(one.trackAt(0)?.path.id).toBe('Return')
  })
  it('retains subsecond differences at a large clock origin and exposes no trajectory time range for fixed stations', () => {
    const epoch = 1_700_000_000
    const timed = parseAcquisition({
      ...header,
      paths: [
        {
          ...route,
          samples: [
            [0, 0, 0, epoch],
            [1, 0, 0, epoch + 0.25],
          ],
        },
        {
          ...route,
          id: 'Pass two',
          samples: [
            [0, 2, 0, epoch + 0.25],
            [3, 2, 0, epoch + 1],
          ],
        },
      ],
    })
    const { items, geometry } = draw(timed, { ...SCANNER, paths: [0, 1] }, [0, 0, 0])
    const { colors } = geometry.points!
    expect(items.domain).toEqual([epoch, epoch + 1])
    expect(colors.slice(3, 6)).toEqual(colors.slice(6, 9))
    expect(colors.slice(3, 6)).not.toEqual(colors.slice(0, 3))
    const fixed = parseAcquisition({ ...header, stations: [{ ...station, time: undefined }] })
    const noSeries = scannerItems(fixed, SCANNER)
    expect(noSeries.domain).toBeNull()
    expect(noSeries.timeline).toBeNull()
    expect(noSeries.trackAt(0)).toBeUndefined()
    expect(noSeries.count).toBe(1)
  })
})
