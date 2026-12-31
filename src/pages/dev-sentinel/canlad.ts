import proj4 from 'proj4'
import { decodePngPixels } from '@pgmaps/geo-toolkit/grids'
import { resolvePaletteScale } from '@pgmaps/geo-toolkit/scales'
import type { MapQuadCoordinates } from '@pgmaps/geo-toolkit/map/map-layers'
import { pointInPolygon } from '../dev-forestry/visibility'
import type { Point } from './examples'

// Original CanLaD 30 m grid, two vertically adjacent 256-cell windows.
// Use the product's own Lambert definition, not the provincial Albers grid.
const projection = proj4(
  'EPSG:4326',
  '+proj=lcc +lat_1=49 +lat_2=77 +lat_0=0 +lon_0=-95 +datum=NAD83 +units=m +no_defs',
)
const west = -1727100
const north = 7478100
const size = 30
const corners: MapQuadCoordinates = [
  [0, 0],
  [256, 0],
  [256, 512],
  [0, 512],
]
export const extent = corners.map(([col, row]) =>
  projection.inverse([west + col * size, north - row * size]),
) as MapQuadCoordinates
export const types = [
  'No detection',
  'Wildfire',
  'Harvest / clearing',
  'Other disturbance',
  'Water expansion',
  'Defoliation + harvest',
  'Low defoliation',
  'Moderate defoliation',
  'High defoliation',
]
export const typeColors = [
  '#000000',
  '#fb643c',
  '#f6ca42',
  '#a78bfa',
  '#39b8f0',
  '#f6ca42',
  '#62ccb2',
  '#62ccb2',
  '#62ccb2',
]
export const yearScale = resolvePaletteScale({
  domain: [1985, 2025],
  classes: 4,
  classification: 'manual',
  breaks: [1995, 2005, 2015],
  colors: ['#5e69c6', '#40c9c4', '#f4ce57', '#fc6941'],
  missingColor: '#000000',
})
type Grid = ReturnType<typeof decodePngPixels>
export function decodeCanlad(bytes: ArrayBuffer | Uint8Array) {
  const grid = decodePngPixels(bytes)
  if (grid.width !== 256 || grid.height !== 512) throw Error('Unexpected CanLaD extent')
  for (let i = 0; i < grid.rgba.length; i += 4) {
    if (grid.rgba[i] >= types.length || grid.rgba[i + 1] > 41 || grid.rgba[i + 2] > 41)
      throw Error('Unexpected CanLaD class or year')
  }
  return grid
}
export function sampleCanlad(grid: Grid, point: Point) {
  const [x, y] = projection.forward(point)
  const col = Math.floor((x - west) / size),
    row = Math.floor((north - y) / size)
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) return undefined
  const offset = 4 * (row * grid.width + col)
  const code = grid.rgba[offset],
    year = grid.rgba[offset + 1]
  const end = grid.rgba[offset + 2]
  if (!code || !year) return null
  // For class 5 the start is insect damage. Only the end dates harvesting.
  return {
    label: types[code],
    year: 1984 + year,
    combined: code === 5,
    harvestYear: code === 5 && end ? end + 1984 : null,
  }
}

/** Count native cell centres, including cells with no mapped event in total.
 * Only the latest per-cell event is available. Never extrapolate beyond this crop. */
export function summarizeCanlad(grid: Grid, polygon: GeoJSON.Polygon) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const coordinates = polygon.coordinates.map((ring) =>
    ring.map(([lng, lat]) => {
      const [x, y] = projection.forward([lng, lat])
      const col = (x - west) / size,
        row = (north - y) / size
      left = Math.min(left, col)
      top = Math.min(top, row)
      right = Math.max(right, col)
      bottom = Math.max(bottom, row)
      return [col, row]
    }),
  )
  // The advertised corner coordinates round-trip within a micrometre.
  const epsilon = 1e-7
  if (
    !(
      left < right &&
      top < bottom &&
      left >= -epsilon &&
      top >= -epsilon &&
      right <= grid.width + epsilon &&
      bottom <= grid.height + epsilon
    )
  )
    return null

  const shape: GeoJSON.Polygon = { type: 'Polygon', coordinates }
  const fire = new Map<number, number>(),
    harvest = new Map<number, number>()
  let total = 0
  for (let row = Math.max(0, Math.floor(top)); row < Math.min(bottom, grid.height); row++) {
    for (let col = Math.max(0, Math.floor(left)); col < Math.min(right, grid.width); col++) {
      if (!pointInPolygon(shape, col + 0.5, row + 0.5)) continue
      total++
      const offset = 4 * (row * grid.width + col)
      const code = grid.rgba[offset]
      if (code !== 1 && code !== 2 && code !== 5) continue
      // For defoliation followed by harvest, only the ending year dates the cut.
      const encoded = grid.rgba[offset + (code === 5 ? 2 : 1)]
      if (!encoded) continue
      const counts = code === 1 ? fire : harvest
      const year = encoded + 1984
      counts.set(year, (counts.get(year) ?? 0) + 1)
    }
  }
  const byYear = (counts: Map<number, number>) =>
    Array.from(counts, ([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year)
  return { total, fire: byYear(fire), harvest: byYear(harvest) }
}

export function paintCanlad(grid: Grid, byYear: boolean) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  canvas.width = grid.width
  canvas.height = grid.height
  const image = ctx.createImageData(grid.width, grid.height)
  const palette = byYear ? Array.from({ length: 42 }, (_, i) => yearScale.colorForValue(i + 1984)) : typeColors
  const rgb = palette.map((color) => {
    ctx.fillStyle = color
    const n = parseInt(ctx.fillStyle.slice(1), 16)
    return [n >> 16, (n >> 8) & 255, n & 255, 255]
  })
  for (let i = 0; i < image.data.length; i += 4) {
    const code = grid.rgba[i],
      year = grid.rgba[i + 1]
    if (code && year) image.data.set(rgb[byYear ? year : code], i)
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
