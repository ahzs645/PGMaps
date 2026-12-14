import type { ToolData } from './insights'
import type { DiningFacts } from '../../maps/foodmap/roulette'
import type { MapAppId } from './catalogue'
import { validCamera, type MapCamera } from './links'

export type Place = {
  title: string
  layer: string
  detail: string[]
  geometry?: GeoJSON.Geometry
  /** When selecting a project, open that package rather than the whole catalogue. */
  project?: string
  color?: string
  /** A category within the data layer, retained with offline rows. */
  legendLabel?: string
  legendOrder?: number
  dining?: DiningFacts
  facts?: ToolData
}
export type SavedPlace = { mode: MapAppId; title: string; camera: MapCamera; project?: string }

export function point(lng: number | null, lat: number | null): GeoJSON.Point | undefined {
  return lng != null && lat != null && validCamera({ lng, lat, z: 0 })
    ? { type: 'Point', coordinates: [lng, lat] }
    : undefined
}

export type MapBounds = [number, number, number, number]

export function boundsFor(g: GeoJSON.Geometry): MapBounds | undefined {
  if (g.type === 'GeometryCollection') return
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  function visit(coords: unknown) {
    if (!Array.isArray(coords)) return
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      west = Math.min(west, coords[0])
      east = Math.max(east, coords[0])
      south = Math.min(south, coords[1])
      north = Math.max(north, coords[1])
    } else coords.forEach(visit)
  }
  visit(g.coordinates)
  if ([west, south, east, north].every(Number.isFinite)) return [west, south, east, north]
}

export function cameraFor(g: GeoJSON.Geometry): MapCamera | undefined {
  const bounds = boundsFor(g)
  if (!bounds) return
  const [west, south, east, north] = bounds
  const c = {
    lng: (west + east) / 2,
    lat: (south + north) / 2,
    z: Math.max(0, Math.min(16, Math.log2(160 / Math.max(east - west, 2 * (north - south))))),
  }
  return validCamera(c) ? c : undefined
}

export function filteredPlaces(places: readonly Place[], query: string, hidden: readonly string[]) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return places.filter((p) => {
    if (hidden.includes(p.layer)) return false
    if (!words.length) return true
    const text = [p.title, p.layer, ...p.detail].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export function featuresFor(places: readonly Place[], keys?: readonly { color: string }[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  places.forEach(({ geometry, color }, i) => {
    if (geometry)
      features.push({
        type: 'Feature',
        geometry,
        properties: { row: i, color: keys?.[i]?.color ?? color ?? '#1467bd' },
      })
  })
  return { type: 'FeatureCollection', features }
}
