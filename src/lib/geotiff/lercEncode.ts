/**
 * A LERC2 encoder (version 3) for one band, as TIFF stores it under Compression 34887: the format
 * Esri's decoder (`lerc`, Apache-2.0, which geotiff.js, GDAL and ArcGIS read with) defines, written
 * here from that decoder's reading of it. See `NOTICE-LERC.md`.
 *
 * The image is cut into 8 × 8 micro blocks. A block is empty, a constant, raw values, or values
 * quantised against the block's minimum in steps of twice the stated maximum error and bit-stuffed,
 * whichever is smaller. Integer cells are always kept exactly (a step of 1). Float cells are kept
 * within `maxError`, or exactly when it is 0 (bit-stuffed only when every value is a whole number).
 * Cells that are not valid (`valid[i] === 0`) go in the blob's mask and are not stored.
 *
 * No DOM and no network.
 */

export type LercCellType = 'int8' | 'uint8' | 'int16' | 'uint16' | 'int32' | 'uint32' | 'float32' | 'float64'
export type LercValues =
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array

const IMAGE_TYPE: Record<LercCellType, number> = {
  int8: 0,
  uint8: 1,
  int16: 2,
  uint16: 3,
  int32: 4,
  uint32: 5,
  float32: 6,
  float64: 7,
}
const TYPE_BYTES = [1, 1, 2, 2, 4, 4, 4, 8]
const BLOCK = 8
const VERSION = 3

export function lercCellType(values: LercValues): LercCellType {
  if (values instanceof Int8Array) return 'int8'
  if (values instanceof Uint8Array) return 'uint8'
  if (values instanceof Int16Array) return 'int16'
  if (values instanceof Uint16Array) return 'uint16'
  if (values instanceof Int32Array) return 'int32'
  if (values instanceof Uint32Array) return 'uint32'
  if (values instanceof Float32Array) return 'float32'
  return 'float64'
}

/** Fletcher-32 as the decoder checks it, over the blob from its height field on. */
export function fletcher32(bytes: Uint8Array): number {
  let sum1 = 0xffff
  let sum2 = 0xffff
  let words = bytes.length >> 1
  let i = 0
  while (words) {
    let take = words >= 359 ? 359 : words
    words -= take
    do {
      sum1 += bytes[i++] << 8
      sum1 += bytes[i++]
      sum2 += sum1
    } while (--take)
    sum1 = (sum1 & 0xffff) + (sum1 >>> 16)
    sum2 = (sum2 & 0xffff) + (sum2 >>> 16)
  }
  if (bytes.length & 1) {
    sum1 += bytes[i] << 8
    sum2 += sum1
  }
  sum1 = (sum1 & 0xffff) + (sum1 >>> 16)
  sum2 = (sum2 & 0xffff) + (sum2 >>> 16)
  return ((sum2 << 16) | sum1) >>> 0
}

class ByteWriter {
  bytes = new Uint8Array(4096)
  view = new DataView(this.bytes.buffer)
  at = 0
  room(n: number) {
    if (this.at + n <= this.bytes.length) return
    let size = this.bytes.length * 2
    while (size < this.at + n) size *= 2
    const grown = new Uint8Array(size)
    grown.set(this.bytes.subarray(0, this.at))
    this.bytes = grown
    this.view = new DataView(grown.buffer)
  }
  u8(v: number) {
    this.room(1)
    this.bytes[this.at++] = v
  }
  i16(v: number) {
    this.room(2)
    this.view.setInt16(this.at, v, true)
    this.at += 2
  }
  value(type: number, v: number) {
    this.room(8)
    const d = this.view
    const at = this.at
    if (type === 0) d.setInt8(at, v)
    else if (type === 1) d.setUint8(at, v)
    else if (type === 2) d.setInt16(at, v, true)
    else if (type === 3) d.setUint16(at, v, true)
    else if (type === 4) d.setInt32(at, v, true)
    else if (type === 5) d.setUint32(at, v, true)
    else if (type === 6) d.setFloat32(at, v, true)
    else d.setFloat64(at, v, true)
    this.at += TYPE_BYTES[type]
  }
  raw(bytes: Uint8Array) {
    this.room(bytes.length)
    this.bytes.set(bytes, this.at)
    this.at += bytes.length
  }
}

/** The mask's bitset (most significant bit first), run-length encoded as the decoder reads it. */
function maskBytes(valid: Uint8Array, count: number): Uint8Array {
  const bitset = new Uint8Array(Math.ceil(count / 8))
  for (let k = 0; k < count; k++) if (valid[k]) bitset[k >> 3] |= 128 >> (k & 7)
  const w = new ByteWriter()
  let i = 0
  const n = bitset.length
  while (i < n) {
    let run = 1
    while (i + run < n && run < 32767 && bitset[i + run] === bitset[i]) run++
    if (run >= 5) {
      w.i16(-run)
      w.u8(bitset[i])
      i += run
      continue
    }
    const start = i
    let length = 0
    while (i < n && length < 32767) {
      let same = 1
      while (i + same < n && same < 5 && bitset[i + same] === bitset[i]) same++
      if (same >= 5) break
      i++
      length++
    }
    w.i16(length)
    w.raw(bitset.subarray(start, start + length))
  }
  w.i16(-32768)
  return w.bytes.slice(0, w.at)
}

/** The offset's type for each reduction code the decoder accepts (`getDataTypeUsed`), smallest last. */
function offsetTypes(imageType: number): number[] {
  switch (imageType) {
    case 2:
      return [2, 1, 0]
    case 3:
      return [3, 1]
    case 4:
      return [4, 3, 2, 1]
    // Type 5 itself is left out: the decoder reads it with a misspelt method and throws.
    case 5:
      return [-1, 3, 1]
    case 6:
      return [6, 2, 1]
    case 7:
      return [7, 6, 4, 2]
    default:
      return [imageType]
  }
}

function fits(type: number, v: number): boolean {
  switch (type) {
    case 0:
      return Number.isInteger(v) && v >= -128 && v <= 127
    case 1:
      return Number.isInteger(v) && v >= 0 && v <= 255
    case 2:
      return Number.isInteger(v) && v >= -32768 && v <= 32767
    case 3:
      return Number.isInteger(v) && v >= 0 && v <= 65535
    case 4:
      return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647
    case 5:
      return Number.isInteger(v) && v >= 0 && v <= 4294967295
    case 6:
      return Math.fround(v) === v || !Number.isFinite(v)
    default:
      return true
  }
}

/** The smallest offset type (and its reduction code) that holds `v` exactly, or none. */
function reduce(imageType: number, v: number): { tc: number; type: number } | null {
  const types = offsetTypes(imageType)
  for (let tc = types.length - 1; tc >= 0; tc--)
    if (types[tc] >= 0 && fits(types[tc], v)) return { tc, type: types[tc] }
  return null
}

/** How the decoder stores a reconstructed value in the image's own type. */
function stored(imageType: number, v: number): number {
  if (imageType === 6) return Math.fround(v)
  if (imageType === 7) return v
  return Math.trunc(v)
}

/** Bit-stuff `count` values of `bits` bits, least significant first in little-endian 32-bit words. */
function stuff(values: Uint32Array, count: number, bits: number): Uint8Array {
  const words = new Uint32Array(Math.ceil((count * bits) / 32) + 1)
  let p = 0
  for (let i = 0; i < count; i++) {
    const n = values[i]
    const w = p >>> 5
    const off = p & 31
    words[w] |= n << off
    if (off + bits > 32) words[w + 1] |= n >>> (32 - off)
    p += bits
  }
  const out = new Uint8Array(Math.ceil((count * bits) / 8))
  const view = new DataView(words.buffer)
  for (let i = 0; i < out.length; i++) out[i] = view.getUint8(i)
  return out
}

export interface LercOptions {
  /** The largest change allowed in a float cell, in its own units; 0 keeps every cell exactly. */
  maxError: number
  /** 1 for a cell that holds a value; without it every cell does. NaN cells are never valid. */
  valid?: Uint8Array | null
}

/** One band as a LERC2 blob. */
export function encodeLerc(values: LercValues, width: number, height: number, options: LercOptions): Uint8Array {
  const count = width * height
  if (values.length < count) throw Error('The LERC encoder was given fewer values than cells.')
  const imageType = IMAGE_TYPE[lercCellType(values)]
  const isFloat = imageType >= 6
  const valid = new Uint8Array(count)
  let numValid = 0
  let zMin = Infinity
  let zMax = -Infinity
  let allWhole = true
  for (let i = 0; i < count; i++) {
    const v = values[i]
    if ((options.valid && !options.valid[i]) || Number.isNaN(v)) continue
    if (isFloat && !Number.isFinite(v)) throw Error('LERC cannot store an infinite value.')
    valid[i] = 1
    numValid++
    if (v < zMin) zMin = v
    if (v > zMax) zMax = v
    if (allWhole && !Number.isInteger(v)) allWhole = false
  }
  if (numValid === 0) zMin = zMax = 0

  // Integers are kept exactly with a step of 1; so are whole-numbered floats asked to be exact.
  let maxZError: number
  if (!isFloat) maxZError = 0.5
  else if (options.maxError > 0) maxZError = options.maxError
  else maxZError = allWhole && zMax - zMin < 2 ** 31 ? 0.5 : 0
  const scale = 2 * maxZError

  const w = new ByteWriter()
  // Header (filled after the blob is written).
  w.room(62)
  w.at = 62
  const mask = numValid > 0 && numValid < count ? maskBytes(valid, count) : new Uint8Array(0)
  w.room(4)
  w.view.setUint32(w.at, mask.length, true)
  w.at += 4
  w.raw(mask)

  if (numValid > 0 && zMin !== zMax) {
    w.u8(0) // not one sweep
    if (imageType <= 1 && Math.abs(maxZError - 0.5) < 1e-5) w.u8(0) // no Huffman
    const block = new Float64Array(BLOCK * BLOCK)
    const quantised = new Uint32Array(BLOCK * BLOCK)
    const blocksY = Math.ceil(height / BLOCK)
    const blocksX = Math.ceil(width / BLOCK)
    const size = TYPE_BYTES[imageType]
    for (let by = 0; by < blocksY; by++) {
      for (let bx = 0; bx < blocksX; bx++) {
        const integrity = (bx & 15) << 2
        let n = 0
        let lo = Infinity
        let hi = -Infinity
        for (let r = by * BLOCK; r < Math.min(height, by * BLOCK + BLOCK); r++)
          for (let c = bx * BLOCK; c < Math.min(width, bx * BLOCK + BLOCK); c++) {
            const i = r * width + c
            if (!valid[i]) continue
            const v = values[i]
            block[n++] = v
            if (v < lo) lo = v
            if (v > hi) hi = v
          }
        if (n === 0) {
          w.u8(2 | integrity)
          continue
        }
        const rawSize = 1 + n * size
        const writeRaw = () => {
          w.u8(0 | integrity)
          for (let k = 0; k < n; k++) w.value(imageType, block[k])
        }
        const offset = reduce(imageType, lo)
        if (lo === hi) {
          if (lo === 0) w.u8(2 | integrity)
          else if (offset && 1 + TYPE_BYTES[offset.type] < rawSize) {
            w.u8(3 | integrity | (offset.tc << 6))
            w.value(offset.type, lo)
          } else writeRaw()
          continue
        }
        if (scale === 0 || !offset) {
          writeRaw()
          continue
        }
        // Quantise against the block's minimum and check every cell reads back within the error.
        const globalNmax = Math.ceil((zMax - lo) / scale)
        let maxN = 0
        let ok = true
        for (let k = 0; k < n; k++) {
          const q = Math.round((block[k] - lo) / scale)
          const back = q < globalNmax ? stored(imageType, lo + q * scale) : zMax
          const slack = isFloat ? Math.abs(block[k]) * 2 ** -23 : 0
          if (Math.abs(back - block[k]) > maxZError + slack) {
            ok = false
            break
          }
          quantised[k] = q
          if (q > maxN) maxN = q
        }
        if (!ok || maxN >= 2 ** 31) {
          writeRaw()
          continue
        }
        if (maxN === 0) {
          w.u8(3 | integrity | (offset.tc << 6))
          w.value(offset.type, lo)
          continue
        }
        const bits = 32 - Math.clz32(maxN)
        const stuffedSize = 1 + TYPE_BYTES[offset.type] + 2 + Math.ceil((n * bits) / 8)
        if (stuffedSize >= rawSize) {
          writeRaw()
          continue
        }
        w.u8(1 | integrity | (offset.tc << 6))
        w.value(offset.type, lo)
        // Count in one byte (bits 6-7 = 2); a block holds at most 64 values.
        w.u8((2 << 6) | bits)
        w.u8(n)
        w.raw(stuff(quantised, n, bits))
      }
    }
  }

  const blobSize = w.at
  const out = w.bytes.slice(0, blobSize)
  const view = new DataView(out.buffer)
  'Lerc2 '.split('').forEach((ch, i) => (out[i] = ch.charCodeAt(0)))
  view.setInt32(6, VERSION, true)
  view.setUint32(14, height, true)
  view.setUint32(18, width, true)
  view.setUint32(22, numValid, true)
  view.setInt32(26, BLOCK, true)
  view.setInt32(30, blobSize, true)
  view.setInt32(34, imageType, true)
  view.setFloat64(38, maxZError, true)
  view.setFloat64(46, zMin, true)
  view.setFloat64(54, zMax, true)
  view.setUint32(10, fletcher32(out.subarray(14, blobSize)), true)
  return out
}
