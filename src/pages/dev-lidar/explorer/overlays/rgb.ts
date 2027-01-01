import type { Cloud } from '../cloud'

/** Choose a 1–2–5 metre increment with at most 240 cells along the longer
 * observed span, plus partially occupied edges. A 100 km local file and a
 * 20 m detail crop can therefore use the same bounded rendering path. */
function cellSize(span: number) {
  const target = Math.max(0.01, span / 240)
  const base = 10 ** Math.floor(Math.log10(target))
  return (target <= base ? 1 : target <= 2 * base ? 2 : target <= 5 * base ? 5 : 10) * base
}

/** Each populated cell stores the row of its highest return. Retain black as
 * a measured colour and leave unobserved cells empty, even inside the hull. */
export function rgbProjection({ positions, xy, ids, elevation, origin }: Cloud) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  const height = (i: number) => elevation?.[i] ?? positions[3 * i + 2]
  for (let i = 0; i < ids.length; i++) {
    const x = xy?.[2 * i] ?? positions[3 * i]
    const y = xy?.[2 * i + 1] ?? positions[3 * i + 1]
    if (!Number.isFinite(x + y + height(i))) continue
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const step = cellSize(Math.max(maxX - minX, maxY - minY))
  // Anchor to projected metres like the survey grids. Keep the subtraction in
  // double precision, including when an origin is a fraction of a metre.
  const west = Math.floor((origin[0] + minX) / step) * step - origin[0]
  const north = Math.ceil((origin[1] + maxY) / step) * step - origin[1]
  const width = Math.max(1, Math.ceil((maxX - west) / step))
  const rows = Math.max(1, Math.ceil((north - minY) / step))
  if (!Number.isFinite(west + north + width + rows) || width > 242 || rows > 242) return null
  const values = new Float64Array(width * rows).fill(NaN)
  let valid = 0
  for (let i = 0; i < ids.length; i++) {
    const x = xy?.[2 * i] ?? positions[3 * i]
    const y = xy?.[2 * i + 1] ?? positions[3 * i + 1]
    const z = height(i)
    if (!Number.isFinite(x + y + z)) continue
    // Match north-first raster registration. Include an exact outer boundary
    // in the last cell, without extending the footprint by an extra row.
    const col = Math.min(width - 1, Math.max(0, Math.floor((x - west) / step)))
    const row = Math.min(rows - 1, Math.max(0, Math.floor((north - y) / step)))
    const index = row * width + col
    const prev = values[index]
    if (!Number.isFinite(prev)) valid++
    else if (z < height(prev) || (z === height(prev) && ids[i] >= ids[prev])) continue
    values[index] = i
  }
  return { step, west, north, width, valid, values }
}
