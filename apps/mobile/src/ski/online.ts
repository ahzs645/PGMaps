import { MAX_VERTICES, normaliseContent } from '@/lib/library/model'
import { SKI_PATH, type SkiSelection } from '@/pages/dev-ski-hills/fieldMap'
import { hasRide, skiMaps, type SkiMapId } from '@/pages/dev-ski-hills/skiDestinations'
import { panLimits, type SkiHill } from '@/pages/dev-ski-hills/skiHill'

/** Only the configured Ski Hills document can report a selection or offer a
 * planned route for review. A message can never write to the library itself. */
export function readSkiMessage(site: string, event: { url: string; data: string }) {
  const page = event.url.split(/[?#]/, 1)[0].replace(/\/$/, '')
  if (page !== site + SKI_PATH || typeof event.data !== 'string' || event.data.length > 512_000) return
  if (event.data === 'ski-document') return { type: 'loaded' } as const
  try {
    const value = JSON.parse(event.data)
    if (typeof value?.hill !== 'string' || !Object.hasOwn(skiMaps, value.hill)) return
    const hill = value.hill as SkiMapId
    if (value.type === 'ski-selection') {
      const selection: SkiSelection = { hill }
      if (value.item != null) {
        if (typeof value.item !== 'string' || value.item.length > 256) return
        selection.item = value.item
      }
      return { type: 'selection', selection } as const
    }
    if (!hasRide(hill) || value.type !== 'ski-save-route' || value.route?.geometry?.coordinates?.length > MAX_VERTICES)
      return
    const route = normaliseContent(value.route)
    if (route?.kind !== 'route' || route.geometry?.type !== 'LineString' || !route.title || !route.tags.includes(hill))
      return
    return { type: 'route', hill, route } as const
  } catch {
    return
  }
}

/** A planned route has to lie on its own hill before the person is asked to save it. */
export function onHill(route: { geometry?: GeoJSON.Geometry | null }, data: SkiHill) {
  const [[west, south], [east, north]] = panLimits(data)
  return (
    route.geometry?.type === 'LineString' &&
    route.geometry.coordinates.every(([x, y]) => x >= west && x <= east && y >= south && y <= north)
  )
}
