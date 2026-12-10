/**
 * One tiled GeoTIFF band in any of the formats PGMaps writes (`TiffFormat`): no compression,
 * PackBits, LZW, Deflate, ZSTD, LERC, LERC + Deflate or LERC + ZSTD, with the predictor that suits
 * the cells. North-up
 * on the grid's own cells and CRS, no data as GDAL_NODATA (NaN allowed), the band's description,
 * scale, offset and unit as GDAL_METADATA. GDAL, QGIS, ArcGIS and geotiff.js read every format.
 *
 * geotiff.js's own writer writes neither compression nor tiles; this replaces it for every raster
 * a person saves. No DOM and no network; Deflate is fflate's, and ZSTD's compressor is passed in
 * (`TiffCodecs`; `loadTiffCodecs` in `src/lib/geotiffCodecs.ts` loads it in the browser).
 */
import { zlibSync } from 'fflate'
import { encodeLerc } from './lercEncode'
import { differenceRows, floatPredictRows, lzw, packBits } from './tiffEncode'

export type GeoTiffCellType = 'uint8' | 'int8' | 'uint16' | 'int16' | 'uint32' | 'int32' | 'float32' | 'float64'
export type GeoTiffValues =
  | Uint8Array
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array
  | Float64Array

/** The compression ways PGMaps writes. LZMA and JPEG XL are read where a decoder exists, never written. */
export type TiffCodec = 'none' | 'packbits' | 'lzw' | 'deflate' | 'zstd' | 'lerc' | 'lerc-deflate' | 'lerc-zstd'

/** Encoders that are not part of this module, passed in where a format needs them. */
export interface TiffCodecs {
  /** ZSTD at a level, 1 to 22. */
  zstd?: (bytes: Uint8Array, level: number) => Uint8Array
}

/** Whether a format needs ZSTD's compressor passed in. */
export const usesZstd = (format: TiffFormat) => format.codec === 'zstd' || format.codec === 'lerc-zstd'
const isLerc = (codec: TiffCodec) => codec === 'lerc' || codec === 'lerc-deflate' || codec === 'lerc-zstd'

export interface TiffFormat {
  codec: TiffCodec
  /** A predictor before the codec: written as 2 for integer cells, 3 for float cells; never with LERC. */
  predictor?: 1 | 2 | 3
  /** Deflate's level, 1 to 9, 6 by default; ZSTD's, 1 to 22, 9 by default (GDAL's). */
  level?: number
  /** LERC only: the largest change allowed in a float cell, in its own units; 0 keeps it exactly. */
  maxError?: number
}

export interface GeoTiffBand {
  width: number
  height: number
  values: GeoTiffValues
  /** The top-left corner and the cell size, in the CRS's units. */
  west: number
  north: number
  cellX: number
  cellY: number
  epsg: number
  /** The vertical CRS of the cell values, in metres (6647 for CGVD2013), where the source states one. */
  verticalEpsg?: number
  /** The no-data value; NaN for a float band whose empty cells are NaN. */
  nodata?: number
  description?: string
  unit?: string
  scale?: number
  offset?: number
  tile?: 256 | 512
}

const COMPRESSION: Record<TiffCodec, number> = {
  none: 1,
  packbits: 32773,
  lzw: 5,
  deflate: 8,
  zstd: 50000,
  lerc: 34887,
  'lerc-deflate': 34887,
  'lerc-zstd': 34887,
}
const ZSTD_LEVEL = 9
const FOUR_GB = 2 ** 32

export function cellTypeOf(values: GeoTiffValues): GeoTiffCellType {
  if (values instanceof Uint8Array) return 'uint8'
  if (values instanceof Int8Array) return 'int8'
  if (values instanceof Uint16Array) return 'uint16'
  if (values instanceof Int16Array) return 'int16'
  if (values instanceof Uint32Array) return 'uint32'
  if (values instanceof Int32Array) return 'int32'
  if (values instanceof Float32Array) return 'float32'
  return 'float64'
}

const BYTES: Record<GeoTiffCellType, 1 | 2 | 4 | 8> = {
  uint8: 1,
  int8: 1,
  uint16: 2,
  int16: 2,
  uint32: 4,
  int32: 4,
  float32: 4,
  float64: 8,
}
const isFloat = (type: GeoTiffCellType) => type === 'float32' || type === 'float64'

/** The predictor a format uses for a cell type: none where it would not apply. */
export function predictorFor(format: TiffFormat, type: GeoTiffCellType): 1 | 2 | 3 {
  if (format.codec === 'none' || isLerc(format.codec)) return 1
  if ((format.predictor ?? 1) === 1) return 1
  return isFloat(type) ? 3 : 2
}

/**
 * GeoTIFF keys: geographic WGS 84 for EPSG:4326, a projected CRS in metres otherwise, and a vertical
 * CRS in metres where one is given.
 */
export function geoKeys(epsg: number, verticalEpsg?: number): number[] {
  const keys =
    epsg === 4326
      ? [1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326]
      : [1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, epsg, 3076, 0, 1, 9001]
  if (verticalEpsg) keys.push(4096, 0, 1, verticalEpsg, 4099, 0, 1, 9001)
  return [1, 1, 0, keys.length / 4, ...keys]
}

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function gdalMetadata(band: GeoTiffBand): string | null {
  const items: string[] = []
  if (band.description)
    items.push(`<Item name="DESCRIPTION" sample="0" role="description">${xml(band.description)}</Item>`)
  if (band.scale !== undefined && band.scale !== 1)
    items.push(`<Item name="SCALE" sample="0" role="scale">${band.scale}</Item>`)
  if (band.offset !== undefined && band.offset !== 0)
    items.push(`<Item name="OFFSET" sample="0" role="offset">${band.offset}</Item>`)
  if (band.unit) items.push(`<Item name="UNITTYPE" sample="0" role="unittype">${xml(band.unit)}</Item>`)
  return items.length ? `<GDALMetadata>${items.join('')}</GDALMetadata>` : null
}

/** One tile's cells, padded past the grid's edge with the fill value. */
function tileCells(band: GeoTiffBand, size: number, tx: number, ty: number, fill: number): GeoTiffValues {
  const Ctor = band.values.constructor as { new (n: number): GeoTiffValues }
  const cells = new Ctor(size * size)
  const x0 = tx * size
  const y0 = ty * size
  const across = Math.min(size, band.width - x0)
  const down = Math.min(size, band.height - y0)
  if (across < size || down < size) cells.fill(fill)
  for (let r = 0; r < down; r++) {
    const from = (y0 + r) * band.width + x0
    ;(cells as Float64Array).set((band.values as Float64Array).subarray(from, from + across), r * size)
  }
  return cells
}

function zstdOf(codecs: TiffCodecs | undefined) {
  if (!codecs?.zstd) throw Error('ZSTD needs its encoder loaded first (loadTiffCodecs).')
  return codecs.zstd
}

function encodeTile(
  cells: GeoTiffValues,
  size: number,
  type: GeoTiffCellType,
  format: TiffFormat,
  codecs: TiffCodecs | undefined,
) {
  if (isLerc(format.codec)) {
    // NaN cells go in LERC's mask; a numeric no-data value is stored as a value, as GDAL writes it,
    // because GDAL reads every masked float cell back as NaN whatever GDAL_NODATA says.
    const blob = encodeLerc(cells, size, size, { maxError: isFloat(type) ? (format.maxError ?? 0) : 0 })
    if (format.codec === 'lerc-deflate') return zlibSync(blob, { level: (format.level ?? 6) as 6 })
    if (format.codec === 'lerc-zstd') return zstdOf(codecs)(blob, format.level ?? ZSTD_LEVEL)
    return blob
  }
  const bytes = new Uint8Array(cells.buffer, cells.byteOffset, cells.byteLength)
  const predictor = predictorFor(format, type)
  if (predictor === 2) differenceRows(bytes, size, size, BYTES[type] as 1 | 2 | 4)
  else if (predictor === 3) floatPredictRows(bytes, size, size, BYTES[type] as 4 | 8)
  switch (format.codec) {
    case 'packbits':
      return packBits(bytes)
    case 'lzw':
      return lzw(bytes)
    case 'deflate':
      return zlibSync(bytes, { level: (format.level ?? 6) as 6 })
    case 'zstd':
      return zstdOf(codecs)(bytes, format.level ?? ZSTD_LEVEL)
    default:
      return bytes.slice()
  }
}

/** Tag types: 2 ASCII, 3 SHORT, 4 LONG, 12 DOUBLE. */
type Tag = [tag: number, type: 2 | 3 | 4 | 12, values: number[] | string]
const SIZE = { 2: 1, 3: 2, 4: 4, 12: 8 } as const
const ascii = (text: string) => text.replace(/[^\x20-\x7e]/g, '?')

export interface WriteProgress {
  (done: number, total: number): void
}

export function writeGeoTiff(
  band: GeoTiffBand,
  format: TiffFormat,
  onProgress?: WriteProgress,
  codecs?: TiffCodecs,
): Uint8Array {
  const { width, height } = band
  if (!(width > 0 && height > 0) || band.values.length < width * height)
    throw Error('The raster has no cells to write.')
  if (!Number.isInteger(band.epsg) || band.epsg <= 0 || band.epsg > 65535)
    throw Error('A CRS (EPSG code) is needed to write a GeoTIFF.')
  if (
    band.verticalEpsg !== undefined &&
    !(Number.isInteger(band.verticalEpsg) && band.verticalEpsg > 0 && band.verticalEpsg <= 65535)
  )
    throw Error('The vertical CRS must be an EPSG code.')
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1)
    throw Error('GeoTIFFs are written on little-endian machines only.')
  if (usesZstd(format)) zstdOf(codecs)
  const type = cellTypeOf(band.values)
  const size = band.tile ?? 256
  const fill = band.nodata ?? 0
  const across = Math.ceil(width / size)
  const down = Math.ceil(height / size)
  const tiles: Uint8Array[] = []
  let written = 0
  for (let ty = 0; ty < down; ty++)
    for (let tx = 0; tx < across; tx++) {
      const tile = encodeTile(tileCells(band, size, tx, ty, fill), size, type, format, codecs)
      tiles.push(tile)
      written += tile.length
      if (written >= FOUR_GB) throw Error('The GeoTIFF would pass 4 GB; save a smaller area.')
      onProgress?.(tiles.length, across * down)
    }

  const tags: Tag[] = [
    [256, 4, [width]],
    [257, 4, [height]],
    [258, 3, [BYTES[type] * 8]],
    [259, 3, [COMPRESSION[format.codec]]],
    [262, 3, [1]],
  ]
  if (band.description) tags.push([270, 2, ascii(band.description)])
  tags.push([277, 3, [1]], [284, 3, [1]], [305, 2, 'PGMaps'])
  const predictor = predictorFor(format, type)
  if (predictor !== 1) tags.push([317, 3, [predictor]])
  tags.push(
    [322, 3, [size]],
    [323, 3, [size]],
    [324, 4, tiles.map(() => 0)],
    [325, 4, tiles.map((t) => t.length)],
    [339, 3, [isFloat(type) ? 3 : type.startsWith('int') ? 2 : 1]],
    [33550, 12, [band.cellX, band.cellY, 0]],
    [33922, 12, [0, 0, 0, band.west, band.north, 0]],
    [34735, 3, geoKeys(band.epsg, band.verticalEpsg)],
  )
  const metadata = gdalMetadata(band)
  if (metadata) tags.push([42112, 2, ascii(metadata)])
  if (band.nodata !== undefined) tags.push([42113, 2, Number.isNaN(band.nodata) ? 'nan' : String(band.nodata)])
  // LercParameters: LERC version 2.4 (as libtiff writes and checks), then the added compression.
  if (isLerc(format.codec))
    tags.push([50674, 4, [4, format.codec === 'lerc-deflate' ? 1 : format.codec === 'lerc-zstd' ? 2 : 0]])
  tags.sort((a, b) => a[0] - b[0])

  const bytesOf = ([, type, values]: Tag) =>
    type === 2 ? (values as string).length + 1 : (values as number[]).length * SIZE[type]
  const ifdSize = 2 + tags.length * 12 + 4
  let at = 8 + ifdSize
  const extraAt = new Map<number, number>()
  for (const tag of tags) {
    const n = bytesOf(tag)
    if (n > 4) {
      at += at % 2
      extraAt.set(tag[0], at)
      at += n
    }
  }
  const tileAt: number[] = []
  for (const t of tiles) {
    at += at % 2
    tileAt.push(at)
    at += t.length
  }
  if (at >= FOUR_GB) throw Error('The GeoTIFF would pass 4 GB; save a smaller area.')
  ;(tags.find((t) => t[0] === 324)![2] as number[]).splice(0, tiles.length, ...tileAt)

  const out = new Uint8Array(at)
  const view = new DataView(out.buffer)
  view.setUint16(0, 0x4949, true)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, tags.length, true)
  const write = (offset: number, [, type, values]: Tag) => {
    if (type === 2) {
      const text = values as string
      for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i)
      out[offset + text.length] = 0
      return
    }
    ;(values as number[]).forEach((v, i) => {
      const o = offset + i * SIZE[type]
      if (type === 3) view.setUint16(o, v, true)
      else if (type === 4) view.setUint32(o, v, true)
      else view.setFloat64(o, v, true)
    })
  }
  tags.forEach((tag, i) => {
    const entry = 10 + i * 12
    const count = tag[1] === 2 ? (tag[2] as string).length + 1 : (tag[2] as number[]).length
    view.setUint16(entry, tag[0], true)
    view.setUint16(entry + 2, tag[1], true)
    view.setUint32(entry + 4, count, true)
    const extra = extraAt.get(tag[0])
    if (extra === undefined) write(entry + 8, tag)
    else {
      view.setUint32(entry + 8, extra, true)
      write(extra, tag)
    }
  })
  view.setUint32(10 + tags.length * 12, 0, true)
  tiles.forEach((t, i) => out.set(t, tileAt[i]))
  return out
}
