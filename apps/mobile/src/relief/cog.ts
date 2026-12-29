/**
 * Reads a small window of heights out of a very large cloud-optimized GeoTIFF over byte ranges.
 *
 * geotiff.js reads a file's whole tile index before its first pixel, 11 MB for one of NRCan's 1 m
 * mosaics; this reads only the index rows and tiles under the window, which is what a phone on a
 * slow connection can afford. It knows the one layout those files use (little-endian BigTIFF, one
 * 32-bit float band, square tiles, LZW or no compression, no predictor) and refuses anything else.
 * No DOM, React Native or network access: the caller brings the byte reader.
 */
export type ReadRange = (url: string, start: number, length: number, signal: AbortSignal) => Promise<Uint8Array>

/** One resolution of the file: the full one first, then its overviews. */
interface Level {
  width: number
  height: number
  tile: number
  compression: number
  /** Where the tile index starts in the file; `inline` when a single tile's entry sits in the header. */
  offsets: { at: number; count: number; inline: boolean }
  sizes: { at: number; count: number; bytes: 4 | 8; inline: boolean }
}
export interface Cog {
  url: string
  levels: Level[]
  /** Projected position of the north-west corner, and metres a cell at full resolution. */
  west: number
  north: number
  cell: number
  nodata: number | null
}

/** The header and every overview's directory sit in the first few kilobytes of a cloud-optimized file. */
const HEADER_BYTES = 16384
/** One 512-cell tile of floats is 1 MB before compression; more than this is not the layout above. */
const MAX_TILE_BYTES = 4 * 1024 * 1024
const MAX_TILES = 16

const u64 = (view: DataView, at: number) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

export async function openCog(url: string, read: ReadRange, signal: AbortSignal): Promise<Cog> {
  const head = await read(url, 0, HEADER_BYTES, signal)
  const view = viewOf(head)
  const refuse = () => Error('This elevation file has a layout Field cannot read.')
  if (head.length < 16 || view.getUint16(0, true) !== 0x4949 || view.getUint16(2, true) !== 43) throw refuse()
  const levels: Level[] = []
  let west = NaN,
    north = NaN,
    cell = NaN,
    nodata: number | null = null
  for (let ifd = u64(view, 8); ifd; ) {
    if (ifd + 8 > head.length) throw refuse()
    const count = u64(view, ifd)
    const end = ifd + 8 + count * 20
    if (end + 8 > head.length) throw refuse()
    const tags = new Map<number, { type: number; count: number; at: number }>()
    for (let p = ifd + 8; p < end; p += 20)
      tags.set(view.getUint16(p, true), { type: view.getUint16(p + 2, true), count: u64(view, p + 4), at: p + 12 })
    const number = (tag: number, otherwise?: number) => {
      const entry = tags.get(tag)
      if (!entry) {
        if (otherwise === undefined) throw refuse()
        return otherwise
      }
      return entry.type === 3
        ? view.getUint16(entry.at, true)
        : entry.type === 4
          ? view.getUint32(entry.at, true)
          : u64(view, entry.at)
    }
    const index = (tag: number) => {
      const entry = tags.get(tag)
      const bytes = entry?.type === 16 ? 8 : entry?.type === 4 ? 4 : 0
      if (!entry || !bytes) throw refuse()
      const inline = entry.count * bytes <= 8
      return { at: inline ? entry.at : u64(view, entry.at), count: entry.count, bytes: bytes as 4 | 8, inline }
    }
    if (!levels.length) {
      const doubles = (tag: number, least: number) => {
        const entry = tags.get(tag)
        const at = entry && u64(view, entry.at)
        if (!entry || at === undefined || entry.type !== 12 || entry.count < least || at + least * 8 > head.length)
          throw refuse()
        return Array.from({ length: least }, (_, i) => view.getFloat64(at + i * 8, true))
      }
      const [sx, sy] = doubles(33550, 2),
        [px, py, , x, y] = doubles(33922, 5)
      if (sx !== sy || !(sx > 0)) throw refuse()
      cell = sx
      west = x - px * sx
      north = y + py * sy
      const missing = tags.get(42113)
      if (missing) {
        const at = missing.count <= 8 ? missing.at : u64(view, missing.at)
        let text = ''
        for (let i = 0; i < missing.count && head[at + i]; i++) text += String.fromCharCode(head[at + i])
        const value = Number(text)
        nodata = text.trim() && Number.isFinite(value) ? value : null
      }
    }
    const tile = number(322)
    const compression = number(259, 1)
    const offsets = index(324)
    if (
      number(323) !== tile ||
      number(258) !== 32 ||
      number(339) !== 3 ||
      number(277, 1) !== 1 ||
      number(317, 1) !== 1 ||
      offsets.bytes !== 8 ||
      (compression !== 1 && compression !== 5)
    )
      throw refuse()
    // A mask or another extra image is not an overview of the ground.
    if (!(number(254, 0) & 4))
      levels.push({ width: number(256), height: number(257), tile, compression, offsets, sizes: index(325) })
    ifd = u64(view, end)
  }
  if (!levels.length) throw refuse()
  return { url, levels, west, north, cell, nodata }
}

/** TIFF's LZW: codes of 9 to 12 bits, high bit first, one code early at each change of width. */
export function decodeLzw(source: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size)
  // A string is its place in what was already written, so nothing is copied twice.
  const from = new Uint32Array(4097),
    length = new Uint16Array(4097)
  let next = 258,
    width = 9,
    bits = 0,
    held = 0,
    at = 0,
    written = 0,
    last = -1,
    lastAt = 0,
    lastLength = 0
  while (written < size) {
    while (held < width) {
      if (at >= source.length) throw Error('Incomplete elevation tile.')
      bits = ((bits << 8) | source[at++]) & 0xffffff
      held += 8
    }
    held -= width
    const code = (bits >>> held) & ((1 << width) - 1)
    if (code === 257) break
    if (code === 256) {
      next = 258
      width = 9
      last = -1
      continue
    }
    const start = written
    if (code < 256) out[written++] = code
    else {
      if (last < 0 || code > next) throw Error('Damaged elevation tile.')
      // The code being defined now is the last string and its own first byte.
      const copy = code === next ? lastAt : from[code],
        count = code === next ? lastLength + 1 : length[code]
      for (let i = 0; i < count && written < size; i++) out[written++] = out[copy + i]
    }
    if (last >= 0 && next < 4096) {
      from[next] = lastAt
      length[next] = lastLength + 1
      next++
    }
    if (next + 1 >= 1 << width && width < 12) width++
    last = code
    lastAt = start
    lastLength = written - start
  }
  if (written < size) throw Error('Incomplete elevation tile.')
  return out
}

/** Where a level's whole-cell window starts, and its cells: metres in the file's own projection. */
export interface CogWindow {
  level: number
  col: number
  row: number
  width: number
  height: number
}

/** Metres a cell at an overview: each one halves the last, give or take a cell at the file's edge. */
export const levelCell = (cog: Cog, level: number) =>
  cog.cell * 2 ** Math.round(Math.log2(cog.levels[0].width / cog.levels[level].width))

/** The window of `cells` a side round a projected place, on the file's own cells (it may run off the file). */
export function cogWindow(cog: Cog, level: number, x: number, y: number, cells: number): CogWindow {
  const cell = levelCell(cog, level)
  return {
    level,
    col: Math.floor((x - cog.west) / cell) - (cells >> 1),
    row: Math.floor((cog.north - y) / cell) - (cells >> 1),
    width: cells,
    height: cells,
  }
}

/** Heights in a window, row 0 to the north; NaN off the file and where it has no ground. */
export async function readCogWindow(
  cog: Cog,
  window: CogWindow,
  read: ReadRange,
  signal: AbortSignal,
): Promise<Float32Array> {
  const level = cog.levels[window.level]
  const { tile: T } = level
  const out = new Float32Array(window.width * window.height).fill(NaN)
  const left = Math.max(0, window.col),
    right = Math.min(level.width, window.col + window.width)
  const top = Math.max(0, window.row),
    bottom = Math.min(level.height, window.row + window.height)
  if (left >= right || top >= bottom) return out
  const across = Math.ceil(level.width / T)
  const first = Math.floor(top / T) * across + Math.floor(left / T)
  const last = Math.floor((bottom - 1) / T) * across + Math.floor((right - 1) / T)
  const tilesAcross = Math.floor((right - 1) / T) - Math.floor(left / T) + 1,
    tilesDown = Math.floor((bottom - 1) / T) - Math.floor(top / T) + 1
  if (tilesAcross * tilesDown > MAX_TILES) throw Error('Choose a smaller piece of ground.')
  if (last >= level.offsets.count || last >= level.sizes.count) throw Error('Incomplete elevation file.')

  // One short read of the index covers every tile row under the window.
  const entries = async (list: { at: number; inline: boolean }, bytes: 4 | 8) => {
    const data = await read(cog.url, list.at + (list.inline ? 0 : first * bytes), (last - first + 1) * bytes, signal)
    const view = viewOf(data)
    return (tile: number) =>
      bytes === 8 ? u64(view, (tile - first) * 8) : view.getUint32((tile - first) * bytes, true)
  }
  const [offset, size] = await Promise.all([entries(level.offsets, 8), entries(level.sizes, level.sizes.bytes)])
  if (signal.aborted) throw Error('Cancelled')

  const reads: Promise<void>[] = []
  for (let ty = Math.floor(top / T); ty * T < bottom; ty++)
    for (let tx = Math.floor(left / T); tx * T < right; tx++) {
      const index = ty * across + tx
      const start = offset(index),
        bytes = size(index)
      // A sparse file leaves out tiles with no ground in them.
      if (!start || !bytes) continue
      if (bytes > MAX_TILE_BYTES) throw Error('This elevation tile is too large.')
      reads.push(
        read(cog.url, start, bytes, signal).then((packed) => {
          if (signal.aborted) throw Error('Cancelled')
          const plain = level.compression === 5 ? decodeLzw(packed, T * T * 4) : packed
          if (plain.length < T * T * 4) throw Error('Incomplete elevation tile.')
          const view = viewOf(plain)
          const x0 = Math.max(left, tx * T),
            x1 = Math.min(right, (tx + 1) * T)
          for (let y = Math.max(top, ty * T); y < Math.min(bottom, (ty + 1) * T); y++) {
            let o = (y - window.row) * window.width + x0 - window.col
            let p = ((y - ty * T) * T + x0 - tx * T) * 4
            for (let x = x0; x < x1; x++, o++, p += 4) {
              const height = view.getFloat32(p, true)
              if (height !== cog.nodata && height > -12000 && height < 12000) out[o] = height
            }
          }
        }),
      )
    }
  await Promise.all(reads)
  return out
}
