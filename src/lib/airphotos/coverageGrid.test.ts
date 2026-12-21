import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping'
import { describe, expect, it } from 'vitest'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { areaGrid, areaRings, cellRuns, cover, gridErrorBoundM2 } from './coverageGrid'
import { rectangle, type XY } from './footprint'

const centre: XY = [1_200_000, 1_000_000]
const at = (dx: number, dy: number): XY => [centre[0] + dx, centre[1] + dy]
const toLngLat = (ring: XY[]) => [...ring, ring[0]].map((p) => albersToLngLat(...p))
const square = (half: number, dx = 0, dy = 0): XY[] => [
  at(dx - half, dy - half),
  at(dx + half, dy - half),
  at(dx + half, dy + half),
  at(dx - half, dy + half),
]

/** The exact answer, by polygon-clipping on simple shapes it handles. */
const areaOf = (m: MultiPolygon) =>
  m.reduce(
    (sum, poly) =>
      sum +
      poly.reduce((s, ring, i) => {
        let a = 0
        for (let k = 0; k + 1 < ring.length; k++) a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
        return s + (i === 0 ? 1 : -1) * Math.abs(a / 2)
      }, 0),
    0,
  )
const closed = (r: XY[]) => [...r, r[0]]
const perimeter = (r: XY[]) =>
  r.reduce((s, p, i) => s + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0)

/** Grid and exact covered area of the footprints over the area, with the grid's error bound. */
function compare(area: GeoJSON.Polygon | GeoJSON.MultiPolygon, rects: XY[][]) {
  const grid = areaGrid(area)
  const open = grid.inArea.slice()
  const cells = rects.reduce((n, r) => n + cover(open, cellRuns(grid, [r])), 0)
  const aoi = areaRings(area).map((p) => p.map(closed)) as MultiPolygon
  const aoiUnion = polygonClipping.union(aoi[0] as Polygon, ...(aoi.slice(1) as Polygon[]))
  const exactArea = areaOf(aoiUnion)
  const union = polygonClipping.union(...(rects.map((r) => [closed(r)]) as [Polygon, ...Polygon[]]))
  const exactCovered = areaOf(polygonClipping.intersection(union, aoiUnion))
  const cell2 = grid.cellM * grid.cellM
  const edges = rects.length * 4 + aoi.flat().length * 4
  const edgeM = rects.reduce((s, r) => s + perimeter(r), 0) + grid.perimeterM
  return {
    grid,
    areaErr: Math.abs(grid.areaCells * cell2 - exactArea),
    areaBound: gridErrorBoundM2(grid, grid.perimeterM, aoi.flat().length * 4),
    coveredErr: Math.abs(cells * cell2 - exactCovered),
    coveredBound: gridErrorBoundM2(grid, edgeM, edges),
    exactPct: (100 * exactCovered) / exactArea,
    gridPct: (100 * cells) / grid.areaCells,
  }
}

describe('coverage on a grid', () => {
  const area: GeoJSON.Polygon = { type: 'Polygon', coordinates: [toLngLat(square(2000))] }

  it('sizes the cells to the budget', () => {
    expect(areaGrid(area).cellM).toBeCloseTo(4, 1)
    expect(areaGrid(area).cols * areaGrid(area).rows).toBeLessThanOrEqual(1_002_001)
    expect(areaGrid(area, { maxCells: 10_000 }).cellM).toBeCloseTo(40, 0)
    expect(areaGrid({ type: 'Polygon', coordinates: [toLngLat(square(10))] }).cellM).toBe(1)
  })

  it('one rectangle half over a square area', () => {
    const c = compare(area, [rectangle(at(2000, 0), 1371.6, 1371.6, 17)])
    expect(c.areaErr).toBeLessThanOrEqual(c.areaBound)
    expect(c.coveredErr).toBeLessThanOrEqual(c.coveredBound)
    expect(Math.abs(c.gridPct - c.exactPct)).toBeLessThan(0.1)
  })

  it('two overlapping rotated rectangles count their overlap once', () => {
    const c = compare(area, [rectangle(at(-500, -300), 1371.6, 1371.6, 33), rectangle(at(400, 500), 1500, 900, 33)])
    expect(c.exactPct).toBeGreaterThan(30)
    expect(c.coveredErr).toBeLessThanOrEqual(c.coveredBound)
    expect(Math.abs(c.gridPct - c.exactPct)).toBeLessThan(0.1)
  })

  it('leaves out a hole in the area', () => {
    const holed: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [toLngLat(square(2000)), toLngLat(square(600, 300))],
    }
    const c = compare(holed, [rectangle(at(0, 0), 1371.6, 1371.6, 61)])
    expect(c.grid.areaCells * c.grid.cellM ** 2).toBeCloseTo(4000 ** 2 - 1200 ** 2, -4)
    expect(c.areaErr).toBeLessThanOrEqual(c.areaBound)
    expect(c.coveredErr).toBeLessThanOrEqual(c.coveredBound)
    expect(Math.abs(c.gridPct - c.exactPct)).toBeLessThan(0.1)
  })

  it('counts overlapping parts of a multipolygon once', () => {
    const parts: GeoJSON.MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [[toLngLat(square(1000, -500))], [toLngLat(square(1000, 500))]],
    }
    const c = compare(parts, [rectangle(at(0, 0), 600, 600, 10)])
    expect(c.areaErr).toBeLessThanOrEqual(c.areaBound)
    expect(Math.abs(c.gridPct - c.exactPct)).toBeLessThan(0.1)
  })
})
