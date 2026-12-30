import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Grid, type NodeXY } from './catalogue'
import type { SiteMap } from './landmarks'
import { groundSection, sampleAt } from './measures'
import { stationAt, traceDistance } from './profileTrace'

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL('./grids/' + name + '.json', import.meta.url), 'utf8'))
const line: NodeXY[] = [
  [0, 0],
  [1, 0],
  [1, 3],
]
const grid: Grid = {
  ...load<Grid>('gibraltar'),
  rows: 4,
  columns: 4,
  step: 10,
  dm: Array.from({ length: 16 }, (_, i) => 1000 + 20 * (i % 4) + 30 * Math.floor(i / 4)),
}

describe('tracing a ground section', () => {
  it('advances by distance through a bend and resumes without crossing the end', () => {
    const profile = groundSection(grid, line)!
    const middle = traceDistance(profile.length, 0, 9000)
    expect(stationAt(profile, middle)).toEqual({ x: 20, y: 105, at: [1, 1] })
    expect(stationAt(profile, 10)).toMatchObject({ x: 10, at: [1, 0] })
    const next = traceDistance(profile.length, middle, 2250)
    expect(stationAt(profile, next)).toEqual({ x: 25, y: 106.5, at: [1, 1.5] })
    expect(traceDistance(profile.length, next, 10_000)).toBe(40)
    expect(stationAt(profile, 40)).toBe(profile.points.at(-1))
  })

  it('hides the marker all the way across a gap, including when crossing a missing triangle', () => {
    const dm = grid.dm.slice()
    dm[5] = null
    const profile = groundSection({ ...grid, dm }, line)!
    expect(stationAt(profile, 10).y).toEqual(102)
    for (const x of [10.001, 15, 20, 24.99, 29.999]) expect(stationAt(profile, x).y).toBeNull()
    expect(stationAt(profile, 30).y).toEqual(108)
  })

  it.each([
    ['gibraltar', 42470999],
    ['highland', 792608765],
    ['fording', 102227978],
    ['milligan', 593383935],
    ['willow', 1230429584],
  ] as const)('follows the rendered terrain at %s, even between chart vertices', (name, id) => {
    const grid = load<Grid>(name)
    const road = load<SiteMap>('map-' + name).features.find((f) => f.id === id)!
    const profile = groundSection(grid, road.paths[0])!
    expect(profile.covered).toBeGreaterThan(200)
    for (let i = 0; i <= 100; i++) {
      const { at, y } = stationAt(profile, traceDistance(profile.length, 0, i * 180))
      const sampled = sampleAt(grid, at)
      if (sampled === null) expect(y).toBeNull()
      else expect(y).toBeCloseTo(sampled, 5)
    }
  })
})
