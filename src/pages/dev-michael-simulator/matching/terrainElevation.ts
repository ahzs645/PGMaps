/** Cell-centred USGS 3DEP elevation for the ride, profile and photo
 * cameras. Rebuild both textures with scripts/michael-simulator/terrain.py. */
import windows from './terrain-windows.json'
export const west = -122,
  east = -113,
  north = 41,
  south = 35
export const density = 224
export const width = density * (east - west)
export const height = density * (north - south)

export const ridgeWidth = Math.max(...windows.map((r) => r.size))
export const ridgeRows = windows.reduce((rows, w) => rows + (w.rows ?? w.size), 0)

// Index the small windows once. Most of a horizon ray only needs the
// overview. Look up that cell without scanning every window for a match.
const bins = 20
const columns = bins * (east - west)
type Block = { left: number; top: number; right: number; bottom: number; offset: number; scale: number }
const index: Block[][] = Array.from({ length: columns * bins * (north - south) }, () => [])
let row = 0
export const ridgeWindows: readonly Block[] = windows.map((w) => {
  const left = w.west,
    top = w.north,
    scale = w.density,
    rows = w.rows ?? w.size
  const block = { left, top, scale, right: left + w.size / scale, bottom: top - rows / scale, offset: row * ridgeWidth }
  for (let y = Math.floor((north - top) * bins); y <= Math.floor((north - block.bottom) * bins); y++) {
    for (let x = Math.floor((left - west) * bins); x <= Math.floor((block.right - west) * bins); x++)
      index[y * columns + x].push(block)
  }
  row += rows
  return block
})

function edgeDistance(b: Block, lng: number, lat: number) {
  return Math.min(lng - b.left, b.right - lng, b.top - lat, lat - b.bottom)
}

function windowAt(lng: number, lat: number) {
  const group = index[Math.floor((north - lat) * bins) * columns + Math.floor((lng - west) * bins)]
  let match: Block | undefined
  if (group)
    for (let j = 0; j < group.length; j++) {
      const b = group[j]
      if (lng <= b.left || lng >= b.right || lat <= b.bottom || lat >= b.top) continue
      // Brunswick Canyon overlaps Pine Nut. Stay on the detailed grid
      // wherever one crop covers the feathered edge of its neighbour.
      if (!match || edgeDistance(b, lng, lat) > edgeDistance(match, lng, lat)) match = b
    }
  return match
}

export function spacingAt(lng: number, lat: number) {
  const scale = windowAt(lng, lat)?.scale
  return scale === 10800 ? 10 : scale ? 30 : 375
}

export function resolutionAt(lng: number, lat: number, fine?: Uint16Array) {
  const metres = fine && spacingAt(lng, lat)
  return metres === 10 ? '8–10 m' : metres === 30 ? '24–31 m' : '400–500 m'
}

/** Ease back to the overview over the outside 0.6 km of each crop.
 * Leave room for interpolation and (on the map) the slope samples. */
export function ridgeWeight(edgeDegrees: number, scale: number, margin = 1.5) {
  return Math.max(0, Math.min(1, (edgeDegrees - margin / scale) / 0.006))
}

export function terrainElevation(data: Uint8ClampedArray, fine?: Uint16Array) {
  if (data.length !== width * height || (fine && fine.length !== ridgeWidth * ridgeRows))
    throw Error('Unexpected Nevada elevation grid')
  return (lng: number, lat: number) => {
    const block = fine && windowAt(lng, lat)
    let weight = 0,
      high = 0
    if (block && fine) {
      const { left, top, scale, offset } = block
      weight = ridgeWeight(edgeDistance(block, lng, lat), scale)
      if (weight) {
        const u = (lng - left) * scale - 0.5,
          v = (top - lat) * scale - 0.5
        const dx = u - Math.floor(u),
          dy = v - Math.floor(v)
        const n = offset + Math.floor(v) * ridgeWidth + Math.floor(u)
        const a = fine[n] + (fine[n + 1] - fine[n]) * dx
        const b = fine[n + ridgeWidth] + (fine[n + ridgeWidth + 1] - fine[n + ridgeWidth]) * dx
        high = (a + (b - a) * dy) / 10
        if (weight === 1) return high
      }
    }
    // Clamp at the centres of the outermost cells. Interpolate at the
    // eastern and southern edges with the last pair of columns and rows.
    const x = Math.max(0, Math.min((lng - west) * density - 0.5, width - 1))
    const y = Math.max(0, Math.min((north - lat) * density - 0.5, height - 1))
    const ix = Math.min(Math.floor(x), width - 2),
      iy = Math.min(Math.floor(y), height - 2)
    const i = iy * width + ix
    const a = data[i] + (data[i + 1] - data[i]) * (x - ix)
    const b = data[i + width] + (data[i + width + 1] - data[i + width]) * (x - ix)
    const base = (a + (b - a) * (y - iy)) * 18 - 100
    return base + weight * (high - base)
  }
}
