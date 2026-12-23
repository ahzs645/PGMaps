import { describe, expect, it } from 'vitest'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'
import { slopeClass, timberClass } from './classes'
import { burn, classHa, frame, hectaresOf, layerHa, makeGrid, openCells, paint, pieces, slopes, unburn } from './grid'

import { nearestRoad } from './road'

const [x0, y0] = lngLatToAlbers(-122.4, 54).map((v) => Math.round(v / 100) * 100)
const box = (west: number, south: number, east: number, north: number): Shape => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ].map(([x, y]) => albersToLngLat(x0 + x, y0 + y)),
  ],
})
const area = box(0, 0, 2000, 1000)

describe('open ground on a grid', () => {
  it('counts what is left under the layers switched on, and again when one is off', () => {
    const grid = makeGrid([area])
    burn(grid, 0, [box(0, 0, 500, 1000)])
    burn(grid, 31, [box(400, 0, 1000, 1000)])
    const left = (mask: number) => hectaresOf(grid, openCells(grid, mask))
    expect(left(0)).toBeCloseTo(200, 0)
    expect(left(1)).toBeCloseTo(150, 0)
    // The two overlap by 10 ha, which is not taken off twice.
    expect(left((1 | (1 << 31)) >>> 0)).toBeCloseTo(100, 0)
    expect(layerHa(grid, 31)).toBeCloseTo(60, 0)
    unburn(grid, 31)
    expect(layerHa(grid, 31)).toBe(0)
    expect(layerHa(grid, 0)).toBeCloseTo(50, 0)
  })
  it('leaves holes out, and says how much of each stand is open', () => {
    const ring = (s: Shape) => (s as GeoJSON.Polygon).coordinates[0]
    const grid = makeGrid([{ type: 'Polygon', coordinates: [ring(area), ring(box(500, 200, 1000, 700))] }])
    const open = openCells(grid, 0)
    expect(hectaresOf(grid, open)).toBeCloseTo(175, 0)
    const stands = new Uint8Array(open.length)
    paint(grid, stands, [{ shape: box(0, 0, 500, 1000), value: 2 }])
    const [unknown, , two] = classHa(grid, open, stands, 3)
    expect(two).toBeCloseTo(50, 0)
    expect(unknown).toBeCloseTo(125, 0)
  })
  it('parts ground joined only by a narrow neck', () => {
    const neck = (half: number) => {
      const grid = makeGrid([area])
      burn(grid, 0, [box(900, 0, 1100, 500 - half), box(900, 500 + half, 1100, 1000)])
      return pieces(grid, openCells(grid, 1))
    }
    expect(neck(20)).toHaveLength(2)
    expect(neck(150)).toHaveLength(1)
    expect(neck(20)[0].hectares).toBeCloseTo(90, -1)
  })
  it('lies within a cell of its true place on a web map, however wide the area', () => {
    const grid = makeGrid([box(0, 0, 37_000, 20_000)])
    const { cols, rows, cells, corners } = frame(grid)
    const [[west, north], , [east, south]] = corners
    const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    for (const [c, r] of [
      [cols >> 1, rows >> 1],
      [cols >> 2, rows >> 3],
    ]) {
      const lng = west + ((c + 0.5) / cols) * (east - west)
      const my = mercator(north) - ((r + 0.5) / rows) * (mercator(north) - mercator(south))
      const lat = (Math.atan(Math.exp(my)) * 360) / Math.PI - 90
      const cell = cells[r * cols + c]
      const [x, y] = lngLatToAlbers(lng, lat)
      expect(Math.abs(grid.x + ((cell % cols) + 0.5) * grid.cell - x)).toBeLessThanOrEqual(grid.cell)
      expect(Math.abs(grid.y + (rows - Math.floor(cell / cols) - 0.5) * grid.cell - y)).toBeLessThanOrEqual(grid.cell)
    }
  })
  it('counts each stand in a piece, and finds the nearest road to it', () => {
    const grid = makeGrid([area])
    burn(grid, 0, [box(900, 0, 1100, 1000)])
    const of = new Uint32Array(grid.inside.length)
    paint(grid, of, [{ shape: box(0, 0, 500, 1000), value: 70_000 }])
    const west = pieces(grid, openCells(grid, 1), undefined, of).find((p) => p.stands!.has(70_000))!
    expect(west.stands!.get(70_000)).toBeCloseTo(50, 0)
    expect(west.stands!.get(0)).toBeCloseTo(40, 0)
    const road = (x: number, surface = 'loose') => ({
      id: x,
      name: `Road ${x}`,
      kind: 'resource' as const,
      surface,
      line: [albersToLngLat(x0 + x, y0 + 100), albersToLngLat(x0 + x, y0 + 900)] as [number, number][],
    })
    // The strip between the two pieces is closed, and the one at 1100 m is 200 m from this piece.
    const near = nearestRoad(grid, west, [road(1500), road(1100)]).road!
    expect(near.name).toBe('Road 1100')
    expect(near.metres).toBeGreaterThan(180)
    expect(near.metres).toBeLessThan(230)
    expect(nearestRoad(grid, west, [road(450)]).road).toMatchObject({ metres: 0, through: true })
    // One that only clips the corner of an edge cell is beside it.
    const clip = {
      ...road(1),
      line: [
        [-50, 990],
        [15, 990],
      ].map(([x, y]) => albersToLngLat(x0 + x, y0 + y)) as [number, number][],
    }
    expect(nearestRoad(grid, west, [clip]).road).toMatchObject({ metres: 0, through: false })
    expect(nearestRoad(grid, west, [road(450, 'overgrown')])).toEqual({ road: undefined, grownIn: true })
    expect(nearestRoad(grid, west, [road(1100), road(1500, 'overgrown')]).grownIn).toBe(false)
    expect(nearestRoad(grid, west, [road(9000)]).road).toBeUndefined()
  })
  it('measures slope, and keeps ground without heights unknown', () => {
    const grid = makeGrid([area])
    const slope = slopes(grid, (lng, lat) => lngLatToAlbers(lng, lat)[0] * 0.4)
    expect(slope[grid.cols * 5 + 5]).toBeCloseTo(40, 0)
    expect([...new Set(slopes(grid, () => NaN))]).toEqual([NaN])
    expect([NaN, 10, 40, 60].map(slopeClass)).toEqual([0, 1, 2, 3])
  })
  it('tells aspen and birch from conifer, and never calls a stand of unknown age old', () => {
    const of = (SPECIES_CD_1: unknown, PROJ_AGE_1?: unknown) =>
      timberClass({ BCLCS_LEVEL_2: 'T', SPECIES_CD_1, PROJ_AGE_1 })
    expect(['AT', 'EP', 'ACT'].map((s) => of(s, 90))).toEqual([3, 3, 3])
    expect([of('SX', 120), of('PLI', 40), of('FDI'), of(null), of(' ')]).toEqual([1, 2, 2, 4, 4])
  })
})
