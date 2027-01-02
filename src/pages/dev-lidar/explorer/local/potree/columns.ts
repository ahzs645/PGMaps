import type { Field, Root } from './header'

// Potree's Brotli layout uses one 48-bit Morton code in each little-endian
// 64-bit word. Take four bits of a single axis from each 12-bit group.
const compact = Uint8Array.from({ length: 4096 }, (_, v) => (v & 1) | ((v >> 2) & 2) | ((v >> 4) & 4) | ((v >> 6) & 8))

function component(view: DataView, at: number, axis: number) {
  const lo = view.getUint32(at, true)
  const hi = view.getUint16(at + 4, true)
  const upper = (lo >>> 24) | (hi << 8)
  return (
    compact[(lo >>> axis) & 4095] |
    (compact[(lo >>> (12 + axis)) & 4095] << 4) |
    (compact[(upper >>> axis) & 4095] << 8) |
    (compact[(upper >>> (12 + axis)) & 4095] << 12)
  )
}

function scalar(view: DataView, field: Field, at: number) {
  switch (field.type) {
    case 'int8':
      return view.getInt8(at)
    case 'uint8':
      return view.getUint8(at)
    case 'int16':
      return view.getInt16(at, true)
    case 'uint16':
      return view.getUint16(at, true)
    case 'int32':
      return view.getInt32(at, true)
    case 'uint32':
      return view.getUint32(at, true)
    case 'int64':
      return Number(view.getBigInt64(at, true))
    case 'uint64':
      return Number(view.getBigUint64(at, true))
    case 'float':
    case 'float32':
      return view.getFloat32(at, true)
    case 'double':
    case 'float64':
      return view.getFloat64(at, true)
    default:
      throw Error('Unsupported Potree attribute.')
  }
}

export function columns(root: Root, data: Uint8Array, count: number) {
  const multiplier = root.packed ? count : 1
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const position = root.fields.get('position')!
  const colour = root.fields.get('rgb')
  const xyz = (row: number, axis: number, bounds: Pick<Root, 'min' | 'max'>) => {
    const at = position.at * multiplier + row * position.stride
    // Most significant XYZ halves precede the least significant halves.
    const quantized = root.packed
      ? (component(view, at, axis) << 16) | component(view, at + 8, axis)
      : view.getInt32(at + 4 * axis, true)
    const value = quantized * root.scale[axis] + root.offset[axis]
    const tolerance = root.scale[axis] + 1e-7
    if (
      value < bounds.min[axis] - tolerance ||
      value > bounds.max[axis] + tolerance ||
      (axis === 2 && Math.abs(value) > 100000)
    )
      throw Error('Point outside Potree bounds. Check the files and coordinate units.')
    return value
  }
  const rgb =
    colour &&
    ((row: number, axis: number) => {
      const at = colour.at * multiplier + row * colour.stride
      if (root.packed) return component(view, at, axis)
      return scalar(view, colour, at + axis * colour.width)
    })

  function reader(name: string, min: number, max: number, integer = true) {
    const field = root.fields.get(name)
    if (!field) return
    if (field.elements !== 1) throw Error('A Potree scalar channel has multiple components.')
    return (row: number) => {
      const raw = scalar(view, field, field.at * multiplier + row * field.stride)
      const value = raw * field.scale + field.offset
      if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
        throw Error('Invalid value in the Potree ' + name + ' channel.')
      return value
    }
  }
  /** A field the explorer has no name for. An unusual value is missing, not a damaged file. */
  function values(field: Field, rows: Uint32Array) {
    return Float64Array.from(rows, (row) => {
      const value = scalar(view, field, field.at * multiplier + row * field.stride) * field.scale + field.offset
      return Number.isFinite(value) ? value : NaN
    })
  }
  return { xyz, rgb, reader, values }
}
