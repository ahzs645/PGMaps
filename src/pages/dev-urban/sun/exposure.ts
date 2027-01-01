import { pointInPolygon, polygonBounds } from '@pgmaps/geo-toolkit/calculations'
import { shadowSweep, type SolarSample } from '@pgmaps/geo-toolkit/planning'
import { MIN_ELEVATION, prepareGround, type GroundScene } from './shadows'

export const GRID_SIZE = 24
export const STEP_MINUTES = 10
export interface ExposureInput extends GroundScene {
  samples: SolarSample[]
}

type GroundPoint = GeoJSON.Feature<GeoJSON.Point, { sun_minutes: number }>

/** Estimate direct sunlight at the centres of a regular open-ground grid.
 * A point is shaded if contained in any swept face, so overlaps count once.
 * Restrict each face to the rows and columns its bounds could touch. */
export function groundExposure({ samples, ...scene }: ExposureInput) {
  const { open, casts, heights } = prepareGround(scene)
  if (!casts.length) throw RangeError('Enter building heights or floor counts to measure ground sun.')
  const ground: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: open }
  const [west, south, east, north] = polygonBounds(scene.site)
  const dx = (east - west) / GRID_SIZE
  const dy = (north - south) / GRID_SIZE
  const cells = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, i): GroundPoint | null => {
    const lng = west + ((i % GRID_SIZE) + 0.5) * dx
    const lat = south + (Math.floor(i / GRID_SIZE) + 0.5) * dy
    return pointInPolygon(ground, lng, lat)
      ? { type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { sun_minutes: 0 } }
      : null
  })
  const points = cells.filter((p): p is GroundPoint => p !== null)
  if (!points.length) throw RangeError('No sample points lie on open ground. Choose a wider site.')

  // Five-minute path samples at odd indices are the ten-minute bin centres.
  const instants = samples.filter((s, i) => i % 2 === 1 && s.altitude >= MIN_ELEVATION)
  if (!instants.length) throw RangeError(`No samples reach ${MIN_ELEVATION}° sun elevation on this day.`)
  const times = instants.map((sun) => {
    const shade = new Set<GroundPoint>()
    for (const { geometry, height } of casts) {
      for (const coordinates of shadowSweep(geometry, height, sun).faces) {
        const polygon: GeoJSON.Polygon = { type: 'Polygon', coordinates }
        const [w, s, e, n] = polygonBounds(polygon)
        const xMax = Math.min(GRID_SIZE - 1, Math.floor((e - west) / dx))
        const yMax = Math.min(GRID_SIZE - 1, Math.floor((n - south) / dy))
        for (let y = Math.max(0, Math.floor((s - south) / dy)); y <= yMax; y++) {
          for (let x = Math.max(0, Math.floor((w - west) / dx)); x <= xMax; x++) {
            const point = cells[y * GRID_SIZE + x]
            if (!point || shade.has(point)) continue
            const [lng, lat] = point.geometry.coordinates
            if (pointInPolygon(polygon, lng, lat)) shade.add(point)
          }
        }
      }
    }
    for (const point of points) if (!shade.has(point)) point.properties.sun_minutes += STEP_MINUTES
    return { ...sun, sunlit: points.length - shade.size }
  })
  const data: GeoJSON.FeatureCollection<GeoJSON.Point, GroundPoint['properties']> = {
    type: 'FeatureCollection',
    features: points,
  }
  return { data, times, ...heights }
}

export type ExposureResult = ReturnType<typeof groundExposure>
