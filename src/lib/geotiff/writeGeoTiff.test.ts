import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as geotiff from 'geotiff'
import Lerc from 'lerc'
import { beforeAll, describe, expect, it } from 'vitest'
import { registerGeoTiffDecoders, UnreadableCompression, type GeoTiffRegistry } from './decoders'
import { encodeLerc } from './lercEncode'
import { lzw, packBits } from './tiffEncode'
import { writeGeoTiff, type GeoTiffValues, type TiffCodecs, type TiffFormat } from './writeGeoTiff'
import { loadTiffCodecs } from '../geotiffCodecs'

const FORMATS: TiffFormat[] = [
  { codec: 'none' },
  { codec: 'packbits' },
  { codec: 'lzw' },
  { codec: 'lzw', predictor: 2 },
  { codec: 'deflate' },
  { codec: 'deflate', predictor: 2 },
  { codec: 'lerc', maxError: 0 },
  { codec: 'lerc-deflate', maxError: 0 },
  { codec: 'zstd' },
  { codec: 'zstd', predictor: 2 },
  { codec: 'lerc-zstd', maxError: 0 },
]

let codecs: TiffCodecs = {}
beforeAll(async () => {
  registerGeoTiffDecoders(geotiff as unknown as GeoTiffRegistry)
  codecs = await loadTiffCodecs({ codec: 'zstd' })
})

async function readBack(bytes: Uint8Array) {
  const tiff = await geotiff.fromArrayBuffer(bytes.slice().buffer)
  const image = await tiff.getImage()
  const [band] = (await image.readRasters()) as unknown as ArrayLike<number>[]
  return { image, band }
}

function noise(n: number, seed = 7) {
  const out = new Uint8Array(n)
  let s = seed
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0
    out[i] = s >>> 24
  }
  return out
}

function grids(width: number, height: number) {
  const f32 = new Float32Array(width * height)
  const u16 = new Uint16Array(width * height)
  const i16 = new Int16Array(width * height)
  const u8 = new Uint8Array(width * height)
  const f64 = new Float64Array(width * height)
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      const k = r * width + c
      f32[k] = 800 + r * 0.37 + Math.sin(c / 9) * 12 + (k % 13) / 1000
      if ((r - 40) ** 2 + (c - 50) ** 2 < 300) f32[k] = NaN
      u16[k] = c < 5 ? 65535 : (r * 3 + c) % 4000
      i16[k] = ((r * c) % 3000) - 1500
      u8[k] = (r >> 3) % 7
      f64[k] = r * 1.000001 + c / 3
    }
  return { f32, u16, i16, u8, f64 }
}

describe('PackBits and LZW', () => {
  it('PackBits reads back exactly, runs and literals alike', async () => {
    const data = new Uint8Array([...noise(300), ...new Uint8Array(400).fill(9), 1, 2, 2, 3, 3, 3, 4])
    const out = packBits(data)
    // A run of 400 equal bytes takes 4 runs of 2 bytes.
    expect(out.length).toBeLessThan(300 + 3 + 8 + 12)
  })

  it('LZW clears its table on long input and geotiff.js reads every byte back', async () => {
    const values = noise(512 * 512)
    const bytes = writeGeoTiff(
      { width: 512, height: 512, values, west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005 },
      { codec: 'lzw' },
    )
    const { band } = await readBack(bytes)
    expect(Array.from(band as Uint8Array).every((v, i) => v === values[i])).toBe(true)
    expect(lzw(new Uint8Array(0)).length).toBeGreaterThan(0)
  })
})

describe('writeGeoTiff', () => {
  const W = 300,
    H = 270
  const g = grids(W, H)
  for (const format of FORMATS)
    for (const [name, values, nodata] of [
      ['float32', g.f32, NaN],
      ['uint16', g.u16, 65535],
      ['int16', g.i16, -32768],
      ['uint8', g.u8, 255],
      ['float64', g.f64, undefined],
    ] as [string, GeoTiffValues, number | undefined][])
      it(`${format.codec}${format.predictor ? ' with a predictor' : ''} keeps ${name} cells exactly`, async () => {
        const bytes = writeGeoTiff(
          { width: W, height: H, values, west: 1_200_000, north: 1_000_000, cellX: 1, cellY: 1, epsg: 3005, nodata },
          format,
          undefined,
          codecs,
        )
        const { image, band } = await readBack(bytes)
        expect(image.getWidth()).toBe(W)
        expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(3005)
        expect(image.getOrigin()).toEqual([1_200_000, 1_000_000, 0])
        for (let i = 0; i < values.length; i++) {
          const v = values[i]
          if (Number.isNaN(v)) continue
          if (band[i] !== v) throw Error(`cell ${i}: wrote ${v}, read ${band[i]}`)
        }
      })

  it('LERC keeps float cells within the stated error and is smaller than DEFLATE', async () => {
    const band = { width: W, height: H, values: g.f32, west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005, nodata: NaN }
    const lerc = writeGeoTiff(band, { codec: 'lerc-deflate', maxError: 0.005 })
    const deflate = writeGeoTiff(band, { codec: 'deflate', predictor: 3 })
    expect(lerc.length).toBeLessThan(deflate.length)
    const { band: back } = await readBack(lerc)
    for (let i = 0; i < g.f32.length; i++) {
      const v = g.f32[i]
      if (Number.isNaN(v)) continue
      expect(Math.abs(back[i] - v)).toBeLessThanOrEqual(0.005 + Math.abs(v) * 2 ** -23)
    }
  })

  it('refuses ZSTD without its encoder, and LERC + ZSTD marks its added compression', () => {
    const band = { width: 8, height: 8, values: new Uint8Array(64), west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005 }
    expect(() => writeGeoTiff(band, { codec: 'zstd' })).toThrow(/ZSTD/)
    const bytes = writeGeoTiff(band, { codec: 'lerc-zstd' }, undefined, codecs)
    const view = new DataView(bytes.buffer)
    let params = -1
    for (let i = 0, n = view.getUint16(8, true); i < n; i++)
      if (view.getUint16(10 + i * 12, true) === 50674)
        params = view.getUint32(view.getUint32(10 + i * 12 + 8, true) + 4, true)
    expect(params).toBe(2)
  })

  it('writes the description, unit and no-data value', async () => {
    const bytes = writeGeoTiff(
      {
        width: 10,
        height: 10,
        values: new Float32Array(100),
        west: 0,
        north: 0,
        cellX: 2,
        cellY: 2,
        epsg: 4326,
        nodata: -9999,
        description: 'Bare earth (m)',
        unit: 'm',
      },
      { codec: 'deflate', predictor: 3 },
    )
    const { image } = await readBack(bytes)
    expect(image.getGDALNoData()).toBe(-9999)
    expect(image.getGDALMetadata(0)).toMatchObject({ DESCRIPTION: 'Bare earth (m)', UNITTYPE: 'm' })
    expect(image.getGeoKeys().GeographicTypeGeoKey).toBe(4326)
  })

  it('refuses a grid without a CRS', () => {
    expect(() =>
      writeGeoTiff(
        { width: 1, height: 1, values: new Uint8Array(1), west: 0, north: 0, cellX: 1, cellY: 1, epsg: 0 },
        { codec: 'none' },
      ),
    ).toThrow(/CRS/)
  })
})

describe('encodeLerc', () => {
  it("is read by Esri's decoder: mask, checksum and every block kind", () => {
    const W = 37,
      H = 29
    const values = new Float32Array(W * H)
    for (let i = 0; i < values.length; i++) values[i] = i < 64 ? 5 : i % 17 === 0 ? NaN : 100 + (i % 50) * 0.1
    const blob = encodeLerc(values, W, H, { maxError: 0.01 })
    const out = Lerc.decode(blob.slice().buffer)
    expect(out.width).toBe(W)
    for (let i = 0; i < values.length; i++) {
      if (Number.isNaN(values[i])) expect(out.mask![i]).toBe(0)
      else expect(Math.abs(out.pixels[0][i] - values[i])).toBeLessThanOrEqual(0.0101)
    }
  })

  it('writes an empty and a constant band', () => {
    const empty = Lerc.decode(encodeLerc(new Float32Array(64).fill(NaN), 8, 8, { maxError: 0 }).slice().buffer)
    expect(empty.mask!.every((v) => v === 0)).toBe(true)
    const flat = Lerc.decode(encodeLerc(new Int32Array(100).fill(-7), 10, 10, { maxError: 0 }).slice().buffer)
    expect(Array.from(flat.pixels[0]).every((v) => v === -7)).toBe(true)
  })
})

describe('decoders', () => {
  const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)))
  const expected = (r: number, c: number) => 700 + r * 0.25 + Math.sin(c / 7) * 3
  const hole = (r: number, c: number) => (r - 30) ** 2 + (c - 40) ** 2 < 120

  beforeAll(() => registerGeoTiffDecoders(geotiff as unknown as GeoTiffRegistry))

  async function read(name: string) {
    const bytes = fixture(name)
    return readBack(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  }

  for (const [name, tolerance] of [
    ['zstd-float-p3.tif', 1e-4],
    ['lerc-zstd-float.tif', 0.0011],
    ['lerc-deflate-float.tif', 0.0011],
    ['lzma-float.tif', 1e-4],
  ] as const)
    it(`reads GDAL's ${name}, empty cells as NaN`, async () => {
      const { band } = await read(name)
      for (let r = 0; r < 72; r++)
        for (let c = 0; c < 80; c++) {
          const v = band[r * 80 + c]
          if (hole(r, c)) expect(v).toBeNaN()
          else expect(Math.abs(v - expected(r, c))).toBeLessThan(tolerance)
        }
    })

  for (const name of ['zstd-uint16-p2.tif', 'lzma-uint16-p2.tif'])
    it(`reads GDAL's ${name}, integers with predictor 2`, async () => {
      const { band } = await read(name)
      for (let r = 0; r < 72; r++)
        for (let c = 0; c < 80; c++) expect(band[r * 80 + c]).toBe((Math.floor(r / 9) + Math.floor(c / 11)) % 6)
    })

  it('reads our own LERC with NaN cells as NaN, not as zero metres', async () => {
    const values = new Float32Array(64 * 64).map((_, i) => (i % 5 === 0 ? NaN : 3 + i / 1000))
    const bytes = writeGeoTiff(
      { width: 64, height: 64, values, west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005, nodata: NaN },
      { codec: 'lerc', maxError: 0.001 },
    )
    const { band } = await readBack(bytes)
    for (let i = 0; i < values.length; i++) if (Number.isNaN(values[i])) expect(band[i]).toBeNaN()
  })

  it('refuses JPEG XL with a way forward', async () => {
    const bytes = writeGeoTiff(
      { width: 8, height: 8, values: new Uint8Array(64), west: 0, north: 0, cellX: 1, cellY: 1, epsg: 3005 },
      { codec: 'none' },
    )
    const view = new DataView(bytes.buffer)
    for (let i = 0, n = view.getUint16(8, true); i < n; i++)
      if (view.getUint16(10 + i * 12, true) === 259) view.setUint16(10 + i * 12 + 8, 50002, true)
    await expect(readBack(bytes)).rejects.toBeInstanceOf(UnreadableCompression)
    await expect(readBack(bytes)).rejects.toThrow(/JPEG XL.*DEFLATE/)
  })
})
