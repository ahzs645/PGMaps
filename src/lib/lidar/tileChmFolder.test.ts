import { duration, estimateTileRun, groundCacheBudgets, modelSecondsLeft } from './tileChmTime'
import { describe, expect, it } from 'vitest'
import { fromArrayBuffer } from 'geotiff'
import { chmGeoTiff } from './chmGeoTiff'
import {
  CHM_METHOD,
  chmVrt,
  decodeGround,
  edgesName,
  encodeGround,
  lentBoxes,
  neighboursOf,
  outputNames,
  parseLidarBcName,
  recordIsCurrent,
  type FolderTile,
} from './tileChmFolder'

const tile = (name: string, box: [number, number, number, number], epsg = 2955): FolderTile => ({
  name,
  size: 100,
  lastModified: 1,
  box,
  epsg,
  points: 10,
  lidarBc: parseLidarBcName(name),
})

describe('tile CHM folder', () => {
  it('reads LidarBC file names', () => {
    expect(parseLidarBcName('bc_083d047_2_3_4_xyes_8_utm11_2020.laz')).toEqual({
      tile: '083d047_2_3_4',
      year: 2020,
      zone: 11,
    })
    expect(parseLidarBcName('bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz')).toEqual({
      tile: '093g086_4_4_4',
      year: 2024,
      zone: 10,
    })
    expect(parseLidarBcName('my_survey.laz')).toBeNull()
  })

  it('finds neighbours of the same survey within reach', () => {
    const tiles = [
      tile('bc_083d047_2_3_4_xyes_8_utm11_2020.laz', [0, 0, 1000, 1000]),
      tile('bc_083d047_2_3_3_xyes_8_utm11_2020.laz', [1010, 0, 2000, 1000]),
      tile('bc_083d047_2_3_2_xyes_8_utm11_2020.laz', [2100, 0, 3000, 1000]),
      // Another survey over the same ground lends nothing.
      tile('bc_083d047_2_3_4_xyes_8_utm11_2018.laz', [0, 0, 1000, 1000]),
      tile('bc_083d047_2_3_1_xyes_8_utm11_2020.laz', [0, 1015, 1000, 2000], 26911),
    ]
    expect(neighboursOf(tiles, 0)).toEqual([1])
    expect(neighboursOf(tiles, 1)).toEqual([0])
    expect(neighboursOf(tiles, 2)).toEqual([])
    expect(lentBoxes(tiles, 0)).toEqual([[990, -20, 2020, 1020]])
  })

  it('stores ground exactly', () => {
    const points = { xy: new Float64Array([386335.04, 5810980.79, 1.5, 2.25]), z: new Float64Array([750.86, -1]) }
    const back = decodeGround(encodeGround(points))
    expect([...back.xy]).toEqual([...points.xy])
    expect([...back.z]).toEqual([...points.z])
    expect(() => decodeGround(new Uint8Array(9))).toThrow()
  })

  it('stands a record only for the same file, method and neighbours', () => {
    const t = tile('bc_083d047_2_3_4_xyes_8_utm11_2020.laz', [0, 0, 10, 10])
    const record = { method: CHM_METHOD, source: { name: t.name, size: 100, lastModified: 1 }, neighbours: ['b', 'a'] }
    expect(recordIsCurrent(record, t, ['a', 'b'])).toBe(true)
    expect(recordIsCurrent(record, t, ['a'])).toBe(false)
    expect(recordIsCurrent({ ...record, method: 'old' }, t, ['a', 'b'])).toBe(false)
    expect(recordIsCurrent(record, { ...t, size: 99 }, ['a', 'b'])).toBe(false)
    expect(outputNames(t)).toEqual({
      tif: 'bc_083d047_2_3_4_xyes_8_utm11_2020_chm1m.tif',
      record: 'bc_083d047_2_3_4_xyes_8_utm11_2020_chm1m.json',
      preview: 'bc_083d047_2_3_4_xyes_8_utm11_2020_chm1m_preview.png',
    })
    const name = edgesName(t, [[0, 0, 10, 10]])
    expect(name).toMatch(/^bc_083d047_2_3_4_xyes_8_utm11_2020_edges_[0-9a-f]{8}\.bin$/)
    expect(edgesName(t, [[0, 0, 10, 11]])).not.toBe(name)
    expect(edgesName({ ...t, lastModified: 2 }, [[0, 0, 10, 10]])).not.toBe(name)
  })

  it('writes a tiled, compressed float GeoTIFF that reads back cell for cell', async () => {
    const width = 300,
      height = 270
    const values = new Float32Array(width * height)
    for (let i = 0; i < values.length; i++) values[i] = i % 7 === 0 ? NaN : ((i * 37) % 4100) / 100
    const bytes = chmGeoTiff({ west: 386335, north: 5812406, width, height, cellM: 1, values }, 2955, 'Canopy height')
    const tiff = await fromArrayBuffer(bytes.buffer as ArrayBuffer)
    const image = await tiff.getImage()
    expect([image.getWidth(), image.getHeight()]).toEqual([width, height])
    expect(image.getOrigin()).toEqual([386335, 5812406, 0])
    expect(image.getResolution()).toEqual([1, -1, 0])
    expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(2955)
    expect(image.fileDirectory.Compression).toBe(8)
    const [read] = (await image.readRasters()) as unknown as Float32Array[]
    for (let i = 0; i < values.length; i++) {
      if (Number.isNaN(values[i])) expect(read[i]).toBeNaN()
      else expect(read[i]).toBe(values[i])
    }
  })

  it('places each tile in the mosaic at its own cells', () => {
    const vrt = chmVrt(2955, [
      { file: 'a_chm1m.tif', grid: { west: 1000, north: 5000, width: 100, height: 50, cellM: 1 } },
      { file: 'b & c_chm1m.tif', grid: { west: 1090, north: 4980, width: 100, height: 50, cellM: 1 } },
    ])
    expect(vrt).toContain('rasterXSize="190" rasterYSize="70"')
    expect(vrt).toContain('<GeoTransform>1000, 1, 0, 5000, 0, -1</GeoTransform>')
    expect(vrt).toContain('<DstRect xOff="90" yOff="20" xSize="100" ySize="50"/>')
    expect(vrt).toContain('b &amp; c_chm1m.tif')
    expect(vrt).not.toContain('PixelFunction')
    const maximum = chmVrt(
      2955,
      [
        { file: 'a.tif', grid: { west: 1000, north: 5000, width: 100, height: 50, cellM: 1 } },
        { file: 'b.tif', grid: { west: 1090, north: 4980, width: 100, height: 50, cellM: 1 } },
      ],
      'max',
    )
    expect(maximum).toContain('subClass="VRTDerivedRasterBand"')
    expect(maximum).toContain('<PixelFunctionType>max</PixelFunctionType>')
    expect(maximum).toContain('propagateNoData="false"')
    expect(maximum.match(/<NODATA>nan<\/NODATA>/g)).toHaveLength(2)
    expect(maximum).toContain('<DstRect xOff="90" yOff="20" xSize="100" ySize="50"/>')
  })
})

it('only discounts eligible LAZ files in the optimistic queue, keeping the full fallback and live work', () => {
  const tiles = [0, 100].map((x) => ({ ...tile(x + '.laz', [x, 0, x + 100, 100]), points: 10000000 }))
  const original = estimateTileRun(tiles, [0, 1], true, 1)
  const mixed = estimateTileRun([{ ...tiles[0], batchLaz: true }, tiles[1]], [0, 1], true, 1)
  expect(mixed.low).toBeCloseTo(10 * (0.35 + 0.7) + 6.7 * 1.5 + 10 * 2.3)
  expect({ ...mixed, low: original.low }).toEqual(original)
  const all = estimateTileRun(
    tiles.map((t) => ({ ...t, batchLaz: true })),
    [0, 1],
    true,
    2,
  )
  expect(all.low).toBeCloseTo(10 * 0.35 + 6.7 * 1.5)
})

it('estimates separate worker queues for shared edges and unfinished models', () => {
  const tiles = [0, 100, 200].map((x) => ({ ...tile(x + '.laz', [x, 0, x + 100, 100]), points: 10000000 }))
  expect(estimateTileRun(tiles, [0], false, 4)).toMatchObject({ low: 23, high: 60, lenders: 0 })
  expect(estimateTileRun(tiles, [1], true, 1)).toMatchObject({ low: 37, high: 104, lenders: 2 })
  const joined = estimateTileRun(tiles, [0, 1, 2], true, 2)
  // Two cached models, then a third without a budget. Fallback remains in the high estimate.
  expect(joined.low).toBeCloseTo(20 * 0.7 + (6.7 + 10) * 2.3)
  expect(joined.high).toBeCloseTo((164 * 4) / 3)
  expect(joined.lenders).toBe(3)
  expect(duration(-22)).toBe('0 s')
  expect(duration(119.8)).toBe('2 min 0 s')
})

it('budgets ground only for unfinished lenders, sharing spare space across small clips', () => {
  const cap = 96 * 1024 * 1024
  const tiles = [10000000, 100, 1000, 30000000, 20000000].map((points, i) => ({
    ...tile(i + '.laz', [0, 0, 100, 100]),
    points,
  }))
  const budgets = groundCacheBudgets(tiles, [1, 2, 3, 4], new Set([0, 2, 3, 4]), 1)
  expect([...budgets]).toEqual([
    [2, 12000],
    [3, cap - 12000],
  ])
  expect(groundCacheBudgets(tiles, [0, 3, 4], new Set([0, 3, 4]), 2).size).toBe(2)
})

it('uses actual model speed and the longest outstanding queue after the edge stage', () => {
  const a = { ...tile('a', [0, 0, 100, 100]), points: 1000000 },
    b = { ...a, name: 'b' }
  const working = { status: 'working' as const, since: 1000, phase: 'edges', share: 0.5 }
  expect(modelSecondsLeft([a], { a: working }, 4, 11000)).toBeNull()
  const cold = { edge: 10, models: 10, elapsed: 10 }
  const mixed = [a, { ...b, points: 10000000 }]
  const starting = { ...working, share: 0 }
  expect(modelSecondsLeft(mixed, { a: working, b: starting }, 2, 11000, cold)).toBeNull()
  expect(modelSecondsLeft(mixed, { a: working, b: working }, 2, 2500, cold)).toBeNull()
  expect(
    modelSecondsLeft(mixed, { a: { ...working, phase: 'ground' }, b: { ...starting, phase: 'ground' } }, 2, 11000),
  ).toBeNull()
  expect(
    modelSecondsLeft([a, b], { a: working, b: working }, 2, 11000, { edge: 1, models: 1, elapsed: 10 }),
  ).toBeCloseTo(70)
  expect(modelSecondsLeft([a], { a: { ...working, phase: 'ground' } }, 4, 0)).toBeNull()
  const done = { status: 'done' as const, resumed: false, record: { seconds: 10 } }
  expect(modelSecondsLeft([a, b], { a: { ...done, resumed: true } }, 4, 11000)).toBeNull()
  expect(modelSecondsLeft([a, b], { a: done }, 4, 11000)).toBeCloseTo(10)
  const reused = { ...done, record: { seconds: 6.7, stats: { reads: { cache: 'reused' } } } }
  expect(modelSecondsLeft([a, b], { a: reused }, 4, 11000)).toBeCloseTo(10)
  expect(modelSecondsLeft([a, b], { a: reused, b: { status: 'waiting', reusingGround: true } }, 4, 11000)).toBeCloseTo(
    6.7,
  )
  expect(modelSecondsLeft([a], { a: { ...working, phase: 'triangulate', reusingGround: true } }, 4, 11000)).toBeNull()
  expect(modelSecondsLeft([a, b], { a: { ...working, phase: 'heights' } }, 1, 11000)).toBeCloseTo(
    (10 * (2 - 0.695)) / 0.695,
  )
})
