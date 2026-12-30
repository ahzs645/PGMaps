import type { GFS_ATMOSPHERE_LEVELS } from './nativeGrid'
import type { ForecastGrid, NativeField, WindLevel } from './types'

export interface GfsStep {
  issued: number
  lead: number
  grid: ForecastGrid
  level: WindLevel | (typeof GFS_ATMOSPHERE_LEVELS)[number]
}
export type GfsField = 'u' | 'v' | 'pressure' | 'surfacePressure' | 'height' | NativeField

// WMO tables 4.1 and 4.2 (meteorological products).
const PARAMETERS = {
  temperature: [0, 0],
  humidity: [1, 1],
  u: [2, 2],
  v: [2, 3],
  pressure: [3, 1],
  surfacePressure: [3, 0],
  height: [3, 5],
} as const

const WIDTH = 720
const POINTS = WIDTH * 361
const INVALID = 'NOAA returned an incomplete or unsupported GFS grid.'

function check(condition: boolean) {
  if (!condition) throw new Error(INVALID)
}

// GRIB2 signed integers use sign-magnitude, including the two scale factors.
function signed(value: number, bits: number) {
  const sign = 2 ** (bits - 1)
  return value >= sign ? sign - value : value
}

/**
 * Only the GFS regular 0.5° grid using WMO GRIB2 templates 3.0, 4.0 and
 * 5.3 / 7.3 (complex packing, second-order spatial differencing).
 * https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/
 * Do not assume a different product, scan order or bitmap is interchangeable.
 */
export function decodeGfs(message: DataView, field: GfsField, step: GfsStep): Float32Array {
  const end = message.byteLength - 4
  check(end > 203 && message.getUint32(0) === 0x47524942 && message.getUint32(end) === 0x37373737)
  check(message.getUint16(6) === 2 && message.getUint32(8) === 0 && message.getUint32(12) === end + 4)
  let at = 16
  function section(id: number, size: number) {
    check(size >= 5 && at + size <= end && message.getUint32(at) === size && message.getUint8(at + 4) === id)
    const view = new DataView(message.buffer, message.byteOffset + at, size)
    at += size
    return view
  }
  const origin = section(1, 21)
  const g = section(3, 72)
  const p = section(4, 34)
  const packing = section(5, 49)
  const bitmap = section(6, 6)
  const dataStart = at + 5
  section(7, end - at)

  // Compare each component to the requested cycle. Date.UTC would normalize
  // a malformed date or hour 24 into a different, potentially matching day.
  const issued = new Date(step.issued)
  check(
    origin.getUint16(5) === 7 &&
      origin.getUint16(12) === issued.getUTCFullYear() &&
      origin.getUint8(14) === issued.getUTCMonth() + 1 &&
      origin.getUint8(15) === issued.getUTCDate() &&
      origin.getUint8(16) === issued.getUTCHours() &&
      origin.getUint8(17) === issued.getUTCMinutes() &&
      origin.getUint8(18) === issued.getUTCSeconds() &&
      step.issued % 1000 === 0,
  )
  check(g.getUint16(12) === 0 && g.getUint32(6) === POINTS && g.getUint32(30) === WIDTH && g.getUint32(34) === 361)
  check(g.getUint32(38) === 0 && g.getUint32(46) === 90_000_000 && g.getUint32(50) === 0 && !(g.getUint8(54) & 8))
  check(g.getUint32(55) === 0x80000000 + 90_000_000 && g.getUint32(59) === 359_500_000)
  check(g.getUint32(63) === 500_000 && g.getUint32(67) === 500_000 && g.getUint8(71) === 0)

  const [category, variable] = PARAMETERS[field]
  const [surface, level] =
    category === 3 && (field !== 'height' || step.level === 'surface')
      ? [field === 'pressure' ? 101 : 1, 0]
      : step.level === 'surface'
        ? [103, category === 2 ? 10 : 2]
        : [100, 100 * step.level]
  check(p.getUint16(7) === 0 && p.getUint8(9) === category && p.getUint8(10) === variable)
  check(p.getUint8(17) === 1 && p.getUint32(18) === step.lead)
  check(p.getUint8(22) === surface && p.getUint8(23) === 0 && p.getUint32(24) === level)
  check(bitmap.getUint8(5) === 255 && packing.getUint32(5) === POINTS && packing.getUint16(9) === 3)
  check(packing.getUint8(21) === 1 && packing.getUint8(22) === 0 && packing.getUint8(47) === 2)

  const values = unpack(message, dataStart, packing)
  const { west, north, width, height } = step.grid
  const result = new Float32Array(width * height)
  // Source longitudes run 0..359.5°, north row first. Preserve grid nodes,
  // including a repeated boundary column for a full-world request.
  for (let row = 0; row < height; row++) {
    const source = ((90 - north) * 2 + row) * WIDTH
    for (let col = 0; col < width; col++)
      result[row * width + col] = values[source + ((west * 2 + WIDTH + col) % WIDTH)]
  }
  return result
}

function unpack(message: DataView, start: number, packing: DataView) {
  const reference = packing.getFloat32(11)
  const binary = 2 ** signed(packing.getUint16(15), 16)
  const decimal = 10 ** -signed(packing.getUint16(17), 16)
  const groups = packing.getUint32(31)
  const extra = 8 * packing.getUint8(48)
  check(groups > 0 && groups <= POINTS && extra > 0 && extra <= 24)
  check(Number.isFinite(reference) && Number.isFinite(binary * decimal) && binary * decimal > 0)

  let bit = start * 8
  const stop = (message.byteLength - 4) * 8
  function take(bits: number) {
    if (!bits) return 0
    check(bits <= 24 && bit + bits <= stop)
    // At most 24 bits plus the bit offset fit in one word. The 7777
    // terminator supplies safe lookahead at the end of the final group.
    const word = message.getUint32(bit >>> 3)
    const value = word >>> (32 - bits - (bit & 7))
    bit += bits
    return value & ((1 << bits) - 1)
  }
  let a = take(extra),
    b = take(extra)
  const minimum = signed(take(extra), extra)
  function descriptors(bits: number, base: number, increment = 1) {
    const result = new Uint32Array(groups)
    for (let i = 0; i < groups; i++) result[i] = base + increment * take(bits)
    bit = (bit + 7) & ~7
    return result
  }
  const offsets = descriptors(packing.getUint8(19), 0)
  const widths = descriptors(packing.getUint8(36), packing.getUint8(35))
  const lengths = descriptors(packing.getUint8(46), packing.getUint32(37), packing.getUint8(41))
  lengths[groups - 1] = packing.getUint32(42)

  const result = new Float32Array(POINTS)
  result[0] = (reference + a * binary) * decimal
  result[1] = (reference + b * binary) * decimal
  let n = 0
  for (let i = 0; i < groups; i++) {
    const bits = widths[i],
      base = minimum + offsets[i]
    const last = n + lengths[i]
    check(last <= POINTS && bits <= 24)
    for (; n < last; n++) {
      const diff = base + take(bits)
      if (n < 2) continue // The two initial values above replace the packed placeholders.
      const value = 2 * b - a + diff
      a = b
      b = value
      result[n] = (reference + value * binary) * decimal
    }
  }
  check(n === POINTS && Math.ceil(bit / 8) * 8 === stop)
  return result
}
