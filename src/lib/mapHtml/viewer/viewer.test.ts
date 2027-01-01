import { fromArrayBuffer } from 'geotiff'
import { describe, expect, it } from 'vitest'
import { besideLine, packCloud, unpackCloud } from './clouds.js'
import {
  cellsInRing,
  closeness,
  colourGrid,
  differenceClasses,
  frameOf,
  geoTiff,
  legendRows,
  packCells,
  placesAlong,
  shareOver,
  subtract,
  summarize,
  unpackCells,
  valueAt,
  type GridCells,
} from './grids.js'

/** Corners of a box, leaning a little as a projected grid does. */
const corners = (west: number, south: number, east: number, north: number, lean = 0) =>
  [
    [west, north],
    [east, north + lean],
    [east + lean, south + lean],
    [west + lean, south],
  ] as const
const grid = (values: number[], width: number, height: number, box = corners(-123, 53, -122.99, 53.01)): GridCells => ({
  ...{ values: Float32Array.from(values), width, height, cell: [10, 10] },
  frame: frameOf(box),
})

describe('a packed grid', () => {
  it('comes back within half a step, with its empty cells empty', () => {
    const values = Array.from({ length: 400 }, (_, i) => (i % 37 === 0 ? NaN : i % 41 === 0 ? -9999 : i * 0.137 - 9))
    const packed = packCells(values, 20, 20, -9999)!
    const back = unpackCells(packed.bytes, 20, 20, packed.base, packed.step)
    values.forEach((value, i) => {
      if (Number.isNaN(value) || value === -9999) expect(back[i]).toBeNaN()
      else expect(Math.abs(back[i] - value)).toBeLessThanOrEqual(packed.step / 2 + 1e-5)
    })
    expect(packed.minimum).toBeCloseTo(1 * 0.137 - 9)
    expect(packed.maximum).toBeCloseTo(399 * 0.137 - 9)
  })

  it('keeps class codes whole, and has nothing to say of an empty one', () => {
    const packed = packCells([1, 2, 7, 255], 2, 2, 255)!
    expect([...unpackCells(packed.bytes, 2, 2, packed.base, packed.step)]).toEqual([1, 2, 7, NaN])
    expect(packCells([NaN, -1], 2, 1, -1)).toBeNull()
  })
})

describe('where a grid lies', () => {
  it('finds a place on a leaning grid again', () => {
    const frame = frameOf(corners(-123, 53, -122.9, 53.1, 0.004))
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [0.3, 0.8],
    ]) {
      const [lng, lat] = frame.place(u, v)
      const [x, y] = frame.at(lng, lat)
      expect(x).toBeCloseTo(u, 6)
      expect(y).toBeCloseTo(v, 6)
    }
  })

  it('reads the cell under a place, and nothing outside', () => {
    const cells = grid([1, 2, 3, 4], 2, 2)
    expect(valueAt(cells, -122.998, 53.008)).toBe(1)
    expect(valueAt(cells, -122.992, 53.002)).toBe(4)
    expect(valueAt(cells, -122.9, 53.002)).toBeNaN()
  })
})

describe('figures', () => {
  const classes = [
    { min: undefined, max: 5, color: null, label: '< 5' },
    { min: 5, max: 10, color: '#ffffff', label: '5 – 10' },
    { min: 10, max: undefined, color: '#000000', label: '10 +' },
  ]

  it('counts each cell in one class, its upper bound included', () => {
    const summary = summarize([0, 4.9, 5, 9.9, 10, 30, NaN], legendRows({ kind: 'classes', classes }, 0, 30))
    expect(summary.counts).toEqual([3, 2, 1])
    expect(summary).toMatchObject({ count: 6, cells: 7, minimum: 0, maximum: 30 })
    expect(summary.mean).toBeCloseTo(59.8 / 6)
    expect(summary.median).toBeGreaterThanOrEqual(4.9)
    expect(summary.median).toBeLessThanOrEqual(9.9)
    expect(shareOver([0, 4.9, 5, 9.9, 10, 30, NaN], 5)).toBeCloseTo(4 / 6)
  })

  it('draws a class with no colour clear', () => {
    const pixels = colourGrid([1, 7, 12, NaN], { kind: 'classes', classes })
    expect([pixels[3], pixels[7], pixels[11], pixels[15]]).toEqual([0, 255, 255, 0])
    expect([...pixels.slice(4, 7)]).toEqual([255, 255, 255])
  })

  it('counts the cells whose middles a drawn area holds', () => {
    const ring = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ] as const
    expect(cellsInRing(ring, 4, 2).sort((a, b) => a - b)).toEqual([0, 1, 4, 5])
  })
})

describe('one grid less another', () => {
  it('subtracts cell by cell, and says where only one has a value', () => {
    const made = subtract(grid([5, 6, NaN, 8], 2, 2), grid([1, 8, 3, NaN], 2, 2))
    expect([...made.values]).toEqual([4, -2, NaN, NaN])
    expect(made).toMatchObject({ averaged: false, both: 2, onlyFirst: 1, onlySecond: 1 })
    expect(closeness(made.values, 2)).toMatchObject({ count: 2, distance: 3, near: 0.5 })
  })

  it('averages the finer one over the cells of the coarser', () => {
    const fine = Array.from({ length: 64 }, (_, i) => (i % 2 ? 10 : 20))
    const made = subtract({ ...grid(fine, 8, 8), cell: [2.5, 2.5] }, grid([1, 2, 3, 4], 2, 2))
    expect(made.averaged).toBe(true)
    expect([...made.values].map((value) => Math.round(value * 100) / 100)).toEqual([14, 13, 12, 11])
  })

  it('has a class for every difference, wider where the two are metres apart', () => {
    for (const apart of [0, 6]) {
      const rows = differenceClasses('m', 60, apart)
      expect(rows).toHaveLength(9)
      expect(rows[0].min).toBeUndefined()
      expect(rows.at(-1)!.max).toBeUndefined()
      for (let i = 1; i < rows.length; i++) expect(rows[i].min).toBe(rows[i - 1].max)
      expect(rows[4].max).toBe(apart ? 1 : 0.05)
    }
  })
})

it('a grid taken away as a GeoTIFF lies where it lay', async () => {
  const bounds = [512000, 5970000, 512006, 5970004]
  const file = geoTiff({ ...grid([1, 2.5, NaN, 4, 5, 6], 3, 2), native: { epsg: 3157, bounds } })
  const image = await (await fromArrayBuffer(file)).getImage()
  expect([image.getWidth(), image.getHeight(), image.getGDALNoData()]).toEqual([3, 2, -9999])
  expect(image.getBoundingBox()).toEqual(bounds)
  expect(image.getGeoKeys()).toMatchObject({ ProjectedCSTypeGeoKey: 3157 })
  const [cells] = (await image.readRasters()) as unknown as [Float32Array]
  expect([...cells]).toEqual([1, 2.5, -9999, 4, 5, 6])
})

describe('a packed cloud', () => {
  const lng = [-122.85, -122.851, -122.8495, -122.85]
  const lat = [53.88, 53.8805, 53.8802, 53.8801]
  const z = [612.25, 640.5, 611.75, 700]
  const kind = [2, 5, 2, 7]

  it('comes back to the centimetre with what it carries', () => {
    const rgb = Uint8Array.from({ length: 12 }, (_, i) => i * 20)
    const { bytes, box } = packCloud({ lng, lat, z, kind, strength: null, rgb })
    const back = unpackCloud(bytes, { count: 4, box, has: ['kind', 'rgb'] })
    // Returns come back sorted by place.
    const from = [...back.z].map((height) => z.findIndex((own) => Math.abs(own - height) < 0.02))
    expect([...from].sort()).toEqual([0, 1, 2, 3])
    from.forEach((was, i) => {
      expect(Math.abs(back.lng[i] - lng[was]) * 65_000).toBeLessThan(0.02)
      expect(Math.abs(back.lat[i] - lat[was]) * 111_000).toBeLessThan(0.02)
      expect(back.kind![i]).toBe(kind[was])
      expect(back.rgb!.map((part) => part[i])).toEqual([...rgb.subarray(was * 3, was * 3 + 3)])
    })
    expect(back.strength).toBeNull()
  })

  it('finds the returns beside a line, without the classes switched off', () => {
    const cloud = { count: 4, lng, lat, z, kind } as unknown as Parameters<typeof besideLine>[0]
    const line = [
      [-122.852, 53.88],
      [-122.848, 53.88],
    ] as const
    const near = (width: number, hidden: number[]) => {
      const found = besideLine(cloud, line, [0, 262], width, new Set(hidden))
      return found.length
    }
    expect(near(4, [])).toBeGreaterThan(0)
    expect(near(200, [])).toBeGreaterThan(near(4, []))
    expect(near(200, [2, 5, 7])).toBe(0)
  })
})

it('places along a line are evenly spaced from its start to its end', () => {
  const places = placesAlong(
    [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
    ],
    [0, 100, 200],
    5,
  )
  expect(places.map(([m]) => m)).toEqual([0, 50, 100, 150, 200])
  expect(places[2].slice(1)).toEqual([0.001, 0])
  expect(places[4].slice(1)).toEqual([0.001, 0.001])
})
