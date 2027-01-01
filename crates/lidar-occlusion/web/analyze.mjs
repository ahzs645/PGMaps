import { example } from './sample.mjs'

export function run(api, bytes, size, seconds) {
  const rows = bytes ? api.decode_las(bytes) : example()
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < rows.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], rows[i + k])
      hi[k] = Math.max(hi[k], rows[i + k])
    }
  }
  const origin = bytes ? lo.map((v) => Math.floor(v / size) * size) : [0, 0, 0]
  const shape = bytes
    ? hi.map((v, k) => Math.floor((v - origin[k]) / size) + 1)
    : [64, 16, 30].map((v) => Math.ceil(v / size))
  if (shape.some((n) => n > 4096) || shape.reduce((n, v) => n * v, 1) > 16777216) {
    throw Error('This grid is too large. Increase the voxel size or crop to a smaller plot.')
  }
  const spec = new Float64Array([...origin, ...shape, size])
  const a = api.analyze_plot(rows, spec, seconds)
  try {
    const cells = a.cells()
    const counts = [0, 0, 0, 0]
    for (const value of cells) counts[value]++
    return {
      origin,
      shape,
      size,
      seconds,
      counts,
      cells,
      groups: a.groups(),
      incomplete: a.incomplete(),
      returns: rows.length / 9,
      track: a.track(),
      beams: a.beams(),
    }
  } finally {
    a.free()
  }
}
