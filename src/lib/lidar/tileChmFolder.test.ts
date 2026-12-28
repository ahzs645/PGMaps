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
  })
})
