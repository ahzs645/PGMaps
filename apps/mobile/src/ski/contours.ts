import type { LayerSpecification } from '@maplibre/maplibre-react-native'
import { gridContours } from '@/lib/mapSheet/contours'
import { simplifyPath } from '@/lib/library/geometry'
import { ONLINE_LABEL_FONT } from '@/lib/fieldNotes/streetStyle'
import {
  WINTER_INTERVALS,
  contourLabelLayout,
  contourLabelPaint,
  contourLinePaint,
  CONTOUR_LABEL_ZOOM,
  type WinterPalette,
} from '@/pages/dev-ski-hills/winterStyle'
import type { skiGrid } from './terrain'

type Grid = ReturnType<typeof skiGrid>
type Point = [number, number]
const bands = Object.keys(WINTER_INTERVALS)
  .map(Number)
  .sort((a, b) => a - b)
const smallest = Math.min(...Object.values(WINTER_INTERVALS).map(([minor]) => minor))
export const SKI_CONTOURS = 'ski-contours'

/** Bilinear positions on the same quadrilateral as the terrain image. The
 * grid coordinates returned by the sheet engine are cell centres. */
export function contourLocation(
  { coordinates: [nw, ne, se, sw], raster: { width, height } }: Grid,
  x: number,
  y: number,
): Point {
  const u = (x + 0.5) / width,
    v = (y + 0.5) / height
  const at = (axis: 0 | 1) => {
    const top = nw[axis] + (ne[axis] - nw[axis]) * u
    const bottom = sw[axis] + (se[axis] - sw[axis]) * u
    return Math.round((top + (bottom - top) * v) * 1e6) / 1e6
  }
  return [at(0), at(1)]
}

/** One source for the whole hill. Compute in strips so JS can yield to the
 * map between batches. Adjacent strips share their last row of samples,
 * never a cell. Keep the geometry immutable as pitch, zoom and visibility change. */
export async function hillContours(
  grid: Grid,
  signal: AbortSignal,
): Promise<GeoJSON.FeatureCollection<GeoJSON.MultiLineString>> {
  const { width, height, elevations, cellSizeMeters } = grid.raster
  const paths = new Map<number, GeoJSON.Position[][]>()
  const rows = Math.max(1, Math.floor(4096 / width))
  for (let y = 0; y < height - 1; y += rows) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    if (signal.aborted) throw Error('Cancelled')
    const end = Math.min(y + rows + 1, height)
    const values = elevations.subarray(y * width, end * width)
    const result = gridContours({ width, height: end - y, values }, smallest)
    for (const { level, lines } of result.levels) {
      const kept = paths.get(level) ?? []
      for (const line of lines) {
        const points = line.map(([x, row]) => contourLocation(grid, x, y + row))
        const reduced = simplifyPath(points, cellSizeMeters * 0.25)
        if (
          reduced.length > 2 ||
          (reduced.length === 2 && (reduced[0][0] !== reduced[1][0] || reduced[0][1] !== reduced[1][1]))
        )
          kept.push(reduced)
      }
      if (kept.length) paths.set(level, kept)
    }
  }
  return {
    type: 'FeatureCollection',
    features: Array.from(paths, ([ele, coordinates]) => {
      const properties: Record<string, number> = { ele }
      for (const zoom of bands) {
        const [minor, major] = WINTER_INTERVALS[zoom]
        properties['z' + zoom] = ele % major === 0 ? 2 : ele % minor === 0 ? 1 : 0
      }
      return { type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates } }
    }),
  }
}

/** Native layer filters cannot depend on zoom. Split into disjoint zoom
 * bands and let MapLibre pick them without asking JS to re-tile the hill. */
export function contourLayers(visible: boolean, palette?: WinterPalette): LayerSpecification[] {
  const visibility = visible ? 'visible' : 'none'
  const layers: LayerSpecification[] = []
  bands.forEach((zoom, i) => {
    const range = { minzoom: zoom, ...(bands[i + 1] ? { maxzoom: bands[i + 1] } : {}), source: SKI_CONTOURS }
    const field = 'z' + zoom
    for (const major of [false, true])
      layers.push({
        ...range,
        type: 'line',
        id: SKI_CONTOURS + (major ? '-major-' : '-minor-') + zoom,
        filter: ['==', ['get', field], major ? 2 : 1],
        layout: { visibility, 'line-join': 'round' },
        paint: contourLinePaint(major, palette),
      })
    if (!bands[i + 1] || bands[i + 1] > CONTOUR_LABEL_ZOOM)
      layers.push({
        ...range,
        type: 'symbol',
        id: SKI_CONTOURS + '-height-' + zoom,
        minzoom: Math.max(zoom, CONTOUR_LABEL_ZOOM),
        filter: ['==', ['get', field], 2],
        layout: { ...contourLabelLayout(ONLINE_LABEL_FONT), visibility },
        paint: contourLabelPaint(palette),
      })
  })
  return layers
}
