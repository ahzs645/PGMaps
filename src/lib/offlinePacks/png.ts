/**
 * A small PNG encoder for the tiles a pack derives on the phone. Classed terrain (slope bands,
 * aspect sectors) has a handful of colours, so it is written as an indexed PNG (PLTE + tRNS, one
 * byte a pixel): on Hermes that encodes a 256 px tile in about 25–50 ms against 115–180 ms for
 * RGBA through fast-png (`docs/offline-packs.md`, spike). More than 256 colours falls back to RGBA.
 * fflate does the deflate; `mapSheet/png.ts` uses `CompressionStream`, which Hermes lacks.
 *
 * Pure: no DOM, React Native or network access.
 */
import { zlibSync, type DeflateOptions } from 'fflate'

type Level = NonNullable<DeflateOptions['level']>

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function join(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)

function header(width: number, height: number, colourType: number) {
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = colourType
  return chunk('IHDR', ihdr)
}

/**
 * PNG bytes for straight RGBA pixels: indexed when the image has at most 256 colours, else RGBA.
 * Rows use no filter (classed pixels gain little from one). `level` is deflate's 0–9.
 */
export function encodePng(rgba: ArrayLike<number>, width: number, height: number, level: Level = 1): Uint8Array {
  if (!(width > 0) || !(height > 0) || rgba.length !== width * height * 4)
    throw Error('The image size does not match its pixels.')
  const palette = new Map<number, number>()
  const indexed = new Uint8Array((width + 1) * height)
  let fits = true
  for (let y = 0; y < height && fits; y++) {
    const row = y * (width + 1)
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      // Fully clear pixels share one entry whatever their colour bytes.
      const key =
        rgba[p + 3] === 0 ? 0 : ((rgba[p] << 24) | (rgba[p + 1] << 16) | (rgba[p + 2] << 8) | rgba[p + 3]) >>> 0
      let index = palette.get(key)
      if (index === undefined) {
        if (palette.size === 256) {
          fits = false
          break
        }
        index = palette.size
        palette.set(key, index)
      }
      indexed[row + 1 + x] = index
    }
  }
  if (fits) {
    const plte = new Uint8Array(palette.size * 3)
    const trns = new Uint8Array(palette.size)
    for (const [key, i] of palette) {
      plte[i * 3] = key >>> 24
      plte[i * 3 + 1] = (key >>> 16) & 255
      plte[i * 3 + 2] = (key >>> 8) & 255
      trns[i] = key & 255
    }
    return join([
      SIGNATURE,
      header(width, height, 3),
      chunk('PLTE', plte),
      chunk('tRNS', trns),
      chunk('IDAT', zlibSync(indexed, { level })),
      chunk('IEND', new Uint8Array()),
    ])
  }
  const raw = new Uint8Array((width * 4 + 1) * height)
  for (let y = 0; y < height; y++)
    for (let i = 0; i < width * 4; i++) raw[y * (width * 4 + 1) + 1 + i] = rgba[y * width * 4 + i]
  return join([
    SIGNATURE,
    header(width, height, 6),
    chunk('IDAT', zlibSync(raw, { level })),
    chunk('IEND', new Uint8Array()),
  ])
}

export const isPng = (bytes: Uint8Array) => bytes.length > 8 && SIGNATURE.every((value, i) => bytes[i] === value)
