import { describe, expect, it } from 'vitest'
import { cellsIn, fieldOf, paintField, readingAt, shadesOf, stretchOf } from './stretch'
import { crsProjection, type RasterWindow } from './window'

const grid = (data: number[], width: number, more: Partial<RasterWindow> = {}): RasterWindow => ({
  epsg: 3857,
  corner: [-13_000_000, 7_000_000],
  cell: [1000, -1000],
  width,
  height: data.length / width,
  data: Float32Array.from(data),
  nodata: null,
  overview: 0,
  sources: ['made up'],
  ...more,
})
const run = Array.from({ length: 1000 }, (_, i) => i)
const GREY = shadesOf(['#000000', '#ffffff'])

describe('a field of readings', () => {
  it('keeps readings through scale, offset and every mark for no data', () => {
    const field = fieldOf(grid([0, 10, 30, -1e32, NaN, 50], 3), { scale: 0.1, offset: -4, nodata: [0] })
    expect([...field.codes].map((code) => code > 0)).toEqual([false, true, true, false, false, true])
    const at = (column: number, row: number) => {
      const [lon, lat] = crsProjection(3857).inverse([
        -13_000_000 + (column + 0.5) * 1000,
        7_000_000 - (row + 0.5) * 1000,
      ])
      return readingAt(field, lon, lat)
    }
    expect(at(1, 0)).toBeCloseTo(-3, 3)
    expect(at(2, 1)).toBeCloseTo(1, 3)
    expect([at(0, 0), at(0, 1), at(9, 9)]).toEqual([null, null, null])
  })

  it.each([
    [4326, [-125, 60], [0.05, -0.05]],
    [32610, [300_000, 6_500_000], [5000, -5000]],
    [3005, [500_000, 1_500_000], [5000, -5000]],
  ] as const)('puts a wide grid in EPSG:%i where it belongs, not only at its corners', (epsg, corner, cell) => {
    const [width, height] = [100, 100]
    // Each cell says where it is, so a cell in the wrong place gives itself away.
    const data = Array.from({ length: width * height }, (_, i) => Math.floor(i / width) * 200 + (i % width))
    const field = fieldOf(grid(data, width, { epsg, corner: [...corner], cell: [...cell] }))
    for (const [column, row] of [
      [50, 50],
      [3, 50],
      [50, 96],
      [20, 80],
      [97, 3],
    ]) {
      const xy: [number, number] = [corner[0] + (column + 0.5) * cell[0], corner[1] + (row + 0.5) * cell[1]]
      const [lon, lat] = epsg === 4326 ? xy : crsProjection(epsg).inverse(xy)
      const reading = readingAt(field, lon, lat)!
      expect(Math.abs(Math.floor(Math.round(reading) / 200) - row)).toBeLessThanOrEqual(1)
      expect(Math.abs((Math.round(reading) % 200) - column)).toBeLessThanOrEqual(1)
    }
  })
})

describe('stretching the colours', () => {
  it('spreads them evenly by value, and lets a spike past the end', () => {
    const { at } = stretchOf(fieldOf(grid([...run, ...run.slice(0, 999), 1e6], 100)), false, null)
    expect(at(0)).toBeGreaterThanOrEqual(0)
    expect(at(1)).toBeLessThan(1100)
  })

  it('gives each colour the same ground when equalised', () => {
    const field = fieldOf(
      grid(
        run.map((i) => i ** 3),
        100,
      ),
    )
    const { table, at } = stretchOf(field, true, null)
    const used = Array<number>(4).fill(0)
    for (const code of field.codes) used[table[code] >> 6]++
    // Small values share codes, since 65,535 steps span the whole range.
    for (const count of used) expect(Math.abs(count - 250)).toBeLessThan(15)
    expect(at(0.5) / 500 ** 3).toBeCloseTo(1, 1)
  })

  it('can go by the cells on screen, and by all of them where the screen has none', () => {
    const field = fieldOf(grid([...run, ...run.map(() => NaN)], 100))
    expect(stretchOf(field, false, [0, 0, 100, 1]).at(1)).toBeCloseTo(99, 0)
    expect(stretchOf(field, false, [0, 15, 100, 20]).at(1)).toBeGreaterThan(900)
    expect(cellsIn(field, [10, 10, 20, 20])).toBeNull()
  })
})

describe('the picture', () => {
  const ridge = fieldOf(
    grid(
      Array.from({ length: 100 }, (_, i) => 50 - Math.abs((i % 10) - 5) * 10),
      10,
    ),
  )
  const flat = { table: new Uint8Array(65_536).fill(128), at: () => 0 }
  const lit = (sun: number | null, column: number) => paintField(ridge, flat, GREY, sun)[(50 + column) * 4]

  it('lights the side facing the sun and shades the other', () => {
    expect(lit(270, 2)).toBeGreaterThan(lit(null, 2))
    expect(lit(270, 8)).toBeLessThan(lit(null, 8))
    expect(lit(90, 2)).toBeLessThan(lit(90, 8))
  })

  it('leaves cells with no reading clear', () => {
    const field = fieldOf(grid([1, NaN, 3, 4], 2))
    const alpha = [...paintField(field, stretchOf(field, false, null), GREY, 315)].filter((_, i) => i % 4 === 3)
    expect(alpha).toEqual([255, 0, 255, 255])
  })
})
