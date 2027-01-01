import { geoClipRectangle, geoPath } from 'd3'
import type { Bounds } from '../projection'
import type { XYTransform } from './art'

// Qt's SVG Tiny reader can truncate an individual path above 32,767 elements.
// Clip filled bands in projected space. Keep the outer ring and holes together,
// do not simplify the calculation geometry or introduce artificial area values.
export function polygonPaths(geometry: GeoJSON.Geometry, project: XYTransform) {
  const paths: string[] = []
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []
  const draw = geoPath()
  for (const polygon of polygons) {
    let count = 0
    const shape: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: polygon.map((ring) =>
        ring.map(([x, y]) => {
          count++
          return project(x, y)
        }),
      ),
    }
    if (count < 14500) {
      const d = draw(shape)
      if (d) paths.push(d)
      continue
    }
    const [[w, n], [e, s]] = draw.bounds(shape)
    function split([x0, y0, x1, y1]: Bounds, depth: number) {
      const clip = geoClipRectangle(x0, y0, x1, y1)
      const d = geoPath({ stream: clip })(shape)
      if (!d) return
      if ((d.match(/[MLZ]/g)?.length ?? 0) < 14500) {
        paths.push(d)
        return
      }
      if (depth >= 10) throw Error('Simplify the polygon before exporting the area inset.')
      if (x1 - x0 > y1 - y0) {
        const x = (x0 + x1) / 2
        split([x0, y0, x, y1], depth + 1)
        split([x, y0, x1, y1], depth + 1)
      } else {
        const y = (y0 + y1) / 2
        split([x0, y0, x1, y], depth + 1)
        split([x0, y, x1, y1], depth + 1)
      }
    }
    split([w - 1, n - 1, e + 1, s + 1], 0)
  }
  return paths
}
