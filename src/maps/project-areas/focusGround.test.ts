import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import { normalizeAreaExplorerWorkspace } from '@/lib/projectAreaExplorer'

import { focusGround } from './focusGround'
import { DENSITY_CLASSES, groundCollection, pieceRows, yearColour } from './focusShapes'

/** A box of 0.1° of latitude whose west and east edges are `from` and `to` tenths of the area's width. */
const strip = (from: number, to: number): AreaShape & { type: 'Polygon' } => {
  const [west, east] = [-125 + from * 0.01, -125 + to * 0.01]
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, 54],
        [east, 54],
        [east, 54.1],
        [west, 54.1],
        [west, 54],
      ],
    ],
  }
}
const footprint = (year: number, from: number, to: number) => ({
  year,
  shape: { type: 'MultiPolygon' as const, coordinates: [strip(from, to).coordinates] },
})
const tile = (year: number, from: number, to: number, density: number | null = 8) => ({
  year,
  density,
  shape: strip(from, to),
})
const area = strip(0, 10)

describe('focusGround', () => {
  it('splits ground with no tile by whether a footprint covers it', () => {
    const ground = focusGround(area, [tile(2018, 0, 2), tile(2018, 2, 4)], [footprint(2018, 0, 7)])
    expect(ground.flownPct).toBeCloseTo(30, 1)
    expect(ground.unflownPct).toBeCloseTo(30, 1)
    expect(ground.flownYears).toEqual([2018])
    expect(ground.againPct).toBe(0)
    expect(ground.pieces.reduce((sum, p) => sum + p.pct, 0)).toBeCloseTo(100, 3)
  })

  it('counts ground two years flew once, and names only years over the gap', () => {
    const ground = focusGround(
      area,
      [tile(2015, 0, 4)],
      [footprint(2019, 5, 8), footprint(2015, 0, 4), footprint(2018, 4, 7)],
    )
    expect(ground.flownPct).toBeCloseTo(40, 1)
    expect(ground.flownYears).toEqual([2018, 2019])
  })

  it('finds listed ground flown again with nothing listed since', () => {
    // 2016 listed over 0–6; flown again in 2019 over 4–8, and listed again over 5–6 only.
    const ground = focusGround(
      area,
      [tile(2016, 0, 6), tile(2019, 5, 6, 12)],
      [footprint(2016, 0, 6), footprint(2019, 4, 8)],
    )
    expect(ground.againPct).toBeCloseTo(10, 1)
    expect(ground.againYears).toEqual([2019])
    expect(ground.flownPct).toBeCloseTo(20, 1)
    expect(ground.byFlight.map((f) => [f.year, Math.round(f.pct), Math.round(f.unlistedPct)])).toEqual([
      [2016, 40, 0],
      [2019, 40, 30],
    ])
    const rows = ground.pieces.map((p) => Object.fromEntries(pieceRows(p)))
    expect(rows).toContainEqual({
      Flown: '2016, 2019',
      'Point cloud listed': '2016',
      'Flown, not listed': '2019',
      'Listed density': '8 points/m²',
    })
    expect(rows).toContainEqual({
      Flown: '2016, 2019',
      'Point cloud listed': '2016, 2019',
      'Listed density': '8, 12 points/m²',
    })
    expect(rows).toContainEqual({ Flown: 'No flight listed', 'Point cloud listed': 'None' })
    expect(groundCollection(ground).features.filter((f) => f.properties!.unlisted)).toHaveLength(2)
  })

  it('does not call older flights under a newer tile missing from the newest view', () => {
    const ground = focusGround(area, [tile(2024, 0, 10)], [footprint(2018, 0, 10), footprint(2024, 0, 10)])
    expect(ground).toMatchObject({ againPct: 0, flownPct: 0, unflownPct: 0 })
    expect(ground.byFlight).toHaveLength(1)
    expect(pieceRows(ground.pieces[0])).toContainEqual(['Flown, not listed', '2018'])
  })

  it('is all unflown without footprints or tiles, and has no density where none is stated', () => {
    const none = focusGround(area, [], [])
    expect(none).toMatchObject({ flownPct: 0, flownYears: [], byFlight: [] })
    expect(none.unflownPct).toBeCloseTo(100, 5)
    const unstated = focusGround(area, [tile(2018, 0, 10, null)], [footprint(2018, 0, 10)])
    expect(pieceRows(unstated.pieces[0]).map(([label]) => label)).toEqual(['Flown', 'Point cloud listed'])
  })
})

describe('the BCTS package', () => {
  it('colours the overview as the focused views do', () => {
    const pkg = JSON.parse(readFileSync('public/data/projects/bcts-operating-areas-lidar.json', 'utf8'))
    for (const level of normalizeAreaExplorerWorkspace(pkg.workspace)!.levels) {
      const classes = (view: string) =>
        level.colourBy
          .find((c) => c.focusView === view)!
          .classes.slice(1)
          .map(({ value, color }) => [value, color])
      const years = classes('flights')
      expect(years).toEqual(years.map(([year]) => [year, yearColour(Number(year))]))
      expect(classes('density')).toEqual(DENSITY_CLASSES.map(({ label, colour }) => [label, colour]))
    }
  })
})
