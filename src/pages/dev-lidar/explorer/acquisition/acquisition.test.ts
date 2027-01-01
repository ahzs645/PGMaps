import { describe, expect, it } from 'vitest'
import { cellCenter, FORMAT, parseAcquisition, type Acquisition } from './acquisition'
import { acquisitionExample } from './example'
import { acquisitionScene, initialOptions, pathLength } from './scene'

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
const options = initialOptions(data)

describe('scanner acquisition JSON', () => {
  it('keeps the downloadable teaching scene explicitly synthetic on import', () => {
    const demo = acquisitionExample()
    expect(demo.source).toBe('synthetic')
    const roundtrip = parseAcquisition(JSON.parse(JSON.stringify(demo)))
    expect(roundtrip).toEqual(demo)
    const scene = acquisitionScene(roundtrip, initialOptions(roundtrip))
    expect(Object.values(scene.totals).every((n) => n > 0)).toBe(true)
    expect(scene.geometry.colors).toHaveLength(scene.count * 3)
    expect(scene.geometry.positions.every(Number.isFinite)).toBe(true)
    expect(scene.geometry.lines.positions.length % 6).toBe(0)
    expect(scene.geometry.lines.colors).toHaveLength(scene.geometry.lines.positions.length)
  })
  it('accepts independent registered products without inventing missing data', () => {
    for (const product of [{ stations: [station] }, { paths: [route] }, { occlusion }]) {
      const d = parseAcquisition({ ...header, ...product })
      const s = acquisitionScene(d, initialOptions(d))
      expect(s.count).toBe('stations' in product ? 1 : 'paths' in product ? 2 : 4)
      expect(s.geometry.bounds.every(Number.isFinite)).toBe(true)
      expect(s.geometry.voxelSize).toBe('occlusion' in product ? 0.125 : undefined)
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
describe('registered scene geometry', () => {
  it('places signed cell indices at true metric centres and preserves sub-metre spacing at large northings', () => {
    const scene = acquisitionScene(data, options)
    expect(cellCenter(data.occlusion!, [-1, 1, 0])).toEqual([499999.9375, 5970000.1875, 712.0625])
    expect(scene.geometry.positions[0] - scene.geometry.positions[3]).toBe(0.125)
    expect(scene.geometry.positions[4] - scene.geometry.positions[10]).toBe(0.125)
    expect(scene.geometry.voxelSize).toBe(0.125)
    expect(scene.cells[3].fraction).toBeNull()
    expect(scene.cells[1].fraction).toBe(0)
  })
  it('keeps the file totals and extent stable across visibility filters and missing fractions', () => {
    const base = acquisitionScene(data, options)
    const filtered = acquisitionScene(data, { ...options, range: [0, 0.1], hidden: ['empty'] })
    expect(filtered.cells.map((c) => c.state)).toEqual(['hit'])
    expect(filtered.geometry.bounds).toEqual(base.geometry.bounds)
    expect(filtered.totals).toEqual({ hit: 1, empty: 1, occluded: 1, unobserved: 1 })
    const onlyMissing = acquisitionScene(data, { ...options, hidden: ['empty', 'occluded', 'hit'] })
    expect(onlyMissing.cells[0].state).toBe('unobserved')
    const none = acquisitionScene(data, { ...options, range: [0.2, 0.8] })
    expect(none.geometry.positions).toHaveLength(0)
    expect(none.geometry.colors).toHaveLength(0)
    const coloured = acquisitionScene(data, { ...options, colour: 'fraction' })
    expect(coloured.geometry.colors).not.toEqual(base.geometry.colors)
    expect(coloured.cells).toEqual(base.cells)
  })
  it('keeps selectable trajectory samples before stations and preserves registration when layers hide', () => {
    const config = { ...options, mode: 'scans' as const }
    const scene = acquisitionScene(data, config)
    expect(scene.count).toBe(3)
    expect(scene.domain).toEqual([50, 57])
    expect(scene.geometry.positions[0]).toBe(scene.geometry.positions[6])
    expect(scene.geometry.positions[2] - scene.geometry.positions[8]).toBe(0.5)
    const noPath = acquisitionScene(data, { ...config, showPath: false })
    expect(noPath.geometry.positions).toEqual(scene.geometry.positions.slice(6))
    const noStations = acquisitionScene(data, { ...config, showStations: false })
    expect(noStations.geometry.positions).toEqual(scene.geometry.positions.slice(0, 6))
    const noOverlays = acquisitionScene(data, { ...config, showPath: false, showStations: false, grid: false })
    expect(noOverlays.count).toBe(0)
    expect(noOverlays.geometry.lines.positions).toHaveLength(0)
  })
  it('changes active path without joining gaps between trajectories', () => {
    const survey: Acquisition = {
      ...data,
      paths: [
        ...data.paths,
        {
          ...data.paths[0],
          id: 'other',
          samples: [
            [0, 0, 0, 101],
            [0, 0, 5, 102],
          ],
        },
      ],
    }
    const next = acquisitionScene(survey, { ...options, mode: 'scans', pathIndex: 1, showStations: false, grid: false })
    expect(next.domain).toEqual([101, 102])
    expect(next.geometry.lines.positions).toHaveLength(6)
    expect(next.geometry.lines.positions[5] - next.geometry.lines.positions[2]).toBe(5)
  })
  it('uses original times across separately positioned paths and never joins their endpoints', () => {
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
    const config = {
      ...options,
      mode: 'scans' as const,
      pathIndex: 2,
      extraPaths: [0],
      showStations: false,
      grid: false,
    }
    const s = acquisitionScene(survey, config)
    expect(s.domain).toEqual([-85, 82])
    expect(s.tracks.map((t) => [t.index, t.offset])).toEqual([
      [0, 0],
      [2, 2],
    ])
    expect(s.count).toBe(5)
    expect(s.geometry.lines.positions).toHaveLength(3 * 6)
    expect(s.geometry.positions[7] - s.geometry.positions[1]).toBe(1)
    expect(s.geometry.colors.slice(0, 3)).toEqual(s.geometry.colors.slice(9, 12))
    expect(s.geometry.colors.slice(0, 3)).not.toEqual(s.geometry.colors.slice(6, 9))
    expect(s.trackAt(1)?.path.id).toBe('B')
    expect(s.trackAt(2)?.path.id).toBe('Return')
    expect(s.trackAt(5)).toBeUndefined()
    const one = acquisitionScene(survey, { ...config, extraPaths: [] })
    expect(one.domain).toEqual([-85, 82])
    expect(one.trackAt(0)?.path.id).toBe('Return')
    const later = acquisitionScene(survey, { ...config, extraPaths: [], pathIndex: 0 })
    expect(later.domain).toEqual([50, 57])
    const grid = acquisitionScene(survey, { ...config, mode: 'occlusion' })
    expect(grid.trackAt(0)).toBeUndefined()
    expect(grid.geometry.lines.positions).toHaveLength(s.geometry.lines.positions.length)
    expect(grid.geometry.lines.colors).toEqual(s.geometry.lines.colors)
    expect(grid.count).toBe(cells.length)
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
    const s = acquisitionScene(timed, { ...initialOptions(timed), extraPaths: [1] })
    expect(s.domain).toEqual([epoch, epoch + 1])
    expect(s.geometry.colors.slice(3, 6)).toEqual(s.geometry.colors.slice(6, 9))
    expect(s.geometry.colors.slice(3, 6)).not.toEqual(s.geometry.colors.slice(0, 3))
    const fixed = parseAcquisition({ ...header, stations: [{ ...station, time: undefined }] })
    const noSeries = acquisitionScene(fixed, initialOptions(fixed))
    expect(noSeries.domain).toBeNull()
    expect(noSeries.timeline).toBeNull()
    expect(noSeries.trackAt(0)).toBeUndefined()
    expect(noSeries.count).toBe(1)
  })
})
