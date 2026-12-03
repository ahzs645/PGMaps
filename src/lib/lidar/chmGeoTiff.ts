/**
 * A canopy height model as a GeoTIFF GDAL and QGIS read directly: one Float32 band, 256-cell tiles,
 * Deflate with the floating-point predictor (TIFF Technical Note 3), NaN for no data, north-up on
 * the grid's own cells and CRS. geotiff.js's own writer writes neither compression nor float tiles.
 *
 * No DOM and no network; the compressor is fflate's.
 */
import { zlibSync } from 'fflate'
import type { ChmGrid } from './tileChm'

const TILE = 256

/** Tag types: 2 ASCII, 3 SHORT, 4 LONG, 12 DOUBLE. */
type Tag = [tag: number, type: 2 | 3 | 4 | 12, values: number[] | string]
const SIZE = { 2: 1, 3: 2, 4: 4, 12: 8 } as const

/** One tile's bytes, the floating-point predictor applied row by row. */
function encodeTile(values: Float32Array, grid: ChmGrid, tx: number, ty: number): Uint8Array {
  const rowBytes = TILE * 4
  const out = new Uint8Array(TILE * rowBytes)
  const sample = new DataView(new ArrayBuffer(4))
  for (let r = 0; r < TILE; r++) {
    const row = ty * TILE + r
    const base = r * rowBytes
    for (let c = 0; c < TILE; c++) {
      const col = tx * TILE + c
      const v = row < grid.height && col < grid.width ? values[row * grid.width + col] : NaN
      sample.setFloat32(0, v, false)
      // Byte planes, most significant first.
      for (let b = 0; b < 4; b++) out[base + b * TILE + c] = sample.getUint8(b)
    }
    for (let i = rowBytes - 1; i > 0; i--) out[base + i] = (out[base + i] - out[base + i - 1]) & 0xff
  }
  return zlibSync(out, { level: 6 })
}

export function chmGeoTiff(grid: ChmGrid, epsg: number, description: string): Uint8Array {
  if (!Number.isInteger(epsg) || epsg <= 0 || epsg > 65535)
    throw Error('A CRS (EPSG code) is needed to write a GeoTIFF.')
  const across = Math.ceil(grid.width / TILE),
    down = Math.ceil(grid.height / TILE)
  const tiles: Uint8Array[] = []
  for (let ty = 0; ty < down; ty++)
    for (let tx = 0; tx < across; tx++) tiles.push(encodeTile(grid.values, grid, tx, ty))

  const tags: Tag[] = [
    [256, 4, [grid.width]],
    [257, 4, [grid.height]],
    [258, 3, [32]],
    [259, 3, [8]],
    [262, 3, [1]],
    [270, 2, description.replace(/[^\x20-\x7e]/g, '?')],
    [277, 3, [1]],
    [284, 3, [1]],
    [305, 2, 'PGMaps'],
    [317, 3, [3]],
    [322, 3, [TILE]],
    [323, 3, [TILE]],
    [324, 4, tiles.map(() => 0)],
    [325, 4, tiles.map((t) => t.length)],
    [339, 3, [3]],
    [33550, 12, [grid.cellM, grid.cellM, 0]],
    [33922, 12, [0, 0, 0, grid.west, grid.north, 0]],
    [34735, 3, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, epsg]],
    [42113, 2, 'nan'],
  ]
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
