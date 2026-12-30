import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Mine, Point } from '../model'
import { colours, corners, decodeOverview, rockId, rockPoint, rockTypes, sample, type Overview } from './grid'

const overview: Overview = JSON.parse(readFileSync(new URL('./bedrock.json', import.meta.url), 'utf8'))
const grid = decodeOverview(overview)

describe('BC Geological Survey overview', () => {
  it('keeps all five classes and gaps distinct and the overview small', () => {
    expect(JSON.stringify(overview).length).toBeLessThan(800_000)
    expect(grid.cells.length).toBe(2048 * 1664)
    const counts = new Uint32Array(grid.units.length)
    for (const id of grid.cells) counts[id]++
    const totals = new Map<string, number>()
    grid.units.forEach((unit, id) => {
      if (!unit) return
      const [kind] = unit
      totals.set(kind, (totals.get(kind) ?? 0) + counts[id])
    })
    expect(grid.units.filter(Boolean)).toHaveLength(2582)
    expect(counts[0]).toBe(grid.cells.length - 1_554_512)
    expect(Object.fromEntries(totals)).toEqual({
      'sedimentary rocks': 839055,
      'intrusive rocks': 311104,
      'volcanic rocks': 284348,
      'metamorphic rocks': 116341,
      'ultramafic rocks': 3664,
    })
    expect(Object.keys(rockTypes).sort()).toEqual([...totals.keys()].sort())
  })

  it('puts the right unit at surveyed cell centres across the province and keeps missing classes transparent', () => {
    const [nw, ne, se, sw] = corners(grid)
    expect(nw[0]).toBeLessThan(-139)
    expect(se[0]).toBeGreaterThan(-114.1)
    expect(nw[1]).toBeGreaterThan(60)
    expect(se[1]).toBeLessThan(48.3)
    expect([ne, sw]).toEqual([
      [se[0], nw[1]],
      [nw[0], se[1]],
    ])
    expect(sample(grid, [-122.75, 53.905])).toEqual([
      'sedimentary rocks',
      'OlPicg - Cenozoic - Oligocene to Pliocene conglomerate, coarse clastic sedimentary rocks',
    ])
    expect(sample(grid, [-119.80797, 50.32311])?.[0]).toBe('volcanic rocks')
    expect(sample(grid, [-126.86531, 50.7864])?.[0]).toBe('intrusive rocks')
    expect(sample(grid, [-118.94279, 49.96668])?.[0]).toBe('metamorphic rocks')
    expect(sample(grid, [-133.70018, 59.40141])?.[0]).toBe('ultramafic rocks')
    expect(sample(grid, [-137, 50])).toBeNull()
    expect(sample(grid, [-107, 55])).toBeNull()
  })

  it('applies filters to RGBA only without changing stored readings', () => {
    const bytes = colours(grid, ['Volcanic'])
    const pixel = (col: number, row: number) => {
      const offset = 4 * (row * grid.width + col)
      return [...bytes.subarray(offset, offset + 4)]
    }
    expect(pixel(1332, 917)).toEqual([255, 205, 117, 255])
    expect(pixel(1570, 1389)).toEqual([0, 0, 0, 0])
    expect(pixel(0, 0)).toEqual([0, 0, 0, 0])
    expect(sample(grid, [-119.80797, 50.32311])?.[0]).toBe('volcanic rocks')
  })

  it('retains the independently queried mine points even when the cell centre differs', () => {
    const mines: Mine[] = JSON.parse(readFileSync(new URL('../mines.json', import.meta.url), 'utf8'))
    const points = mines.filter((m) => m.geology)
    expect(points).toHaveLength(25)
    expect(points.filter((m) => sample(grid, m.at)?.[1] !== m.rock)).toHaveLength(5)
    expect(
      points
        .filter((m) => sample(grid, m.at)?.[0] !== m.geology)
        .map((m) => m.name)
        .sort(),
    ).toEqual(['Elk', 'Mount Milligan', 'Red Lake'])
  })

  it('encodes a reusable map location and rejects invalid links and incomplete data', () => {
    const at: Point = [-122.75, 53.905]
    expect(rockPoint(rockId(at))).toEqual(at)
    expect(rockPoint('mount-milligan')).toBeNull()
    expect(rockPoint('rock--122.750000_96.200000')).toBeNull()
    expect(rockPoint('rock-999.000000_53.900000')).toBeNull()
    expect(() => decodeOverview({ ...overview, width: 2 })).toThrow('Incomplete bedrock overview')
  })
})
