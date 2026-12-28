import { byId, matchesTransitStop, STOP_FILTERS } from '@/maps/pgdata/transit/network'
import { routeSortValue } from '@/lib/mapApps/transitLegend'
import type { Place } from '@/lib/mapApps/places'
import { routeNumber } from './transitDiagram'

export type TransitSelection = { hidden: string[]; categories: string[]; filter: string; focus: string }
export const allTransit: TransitSelection = { hidden: [], categories: [], filter: 'all', focus: '' }

/** Directions of a route share a display ID. Older offline snapshots can lack
 * assignments or city inventory, so never infer a positive flag from a label. */
export function transitFilters(places: Place[], selection: TransitSelection) {
  const ids = new Set<string>()
  let city = false,
    assignments = false
  for (const p of places) {
    const id = routeNumber(p)
    if (id) ids.add(id)
    if (p.facts?.stopCity) city = true
    if (p.facts?.stopRoutes?.length) assignments = true
  }
  const routes = [...ids]
    .sort((a, b) => routeSortValue(a) - routeSortValue(b))
    .map((id) => ({
      id,
      name: byId.get(id)?.name ?? 'Route ' + id,
      color: byId.get(id)?.color ?? '#64748b',
    }))
  const hidden = new Set(selection.hidden.filter((id) => ids.has(id)))
  const categories = new Set(selection.categories)
  const focus = ids.has(selection.focus) ? selection.focus : ''
  const filters = city ? STOP_FILTERS : STOP_FILTERS.filter((item) => item.value === 'all' || item.value === 'shelter')
  const filter = filters.some((option) => option.value === selection.filter) ? selection.filter : 'all'
  const empty = new Set<string>()
  const filtered =
    hidden.size || focus || categories.size || filter !== 'all'
      ? places.filter((place) => {
          const id = routeNumber(place)
          if (id) return !hidden.has(id) && (!focus || id === focus)
          const stop = place.facts
          if (!stop?.stop) return true
          return matchesTransitStop(
            { city: stop.stopCity, exchange: stop.exchange, routes: stop.stopRoutes ?? [] },
            assignments ? hidden : empty,
            assignments ? focus : null,
            filter,
            categories,
          )
        })
      : places
  return { filtered, hidden, categories, filters, focus, filter, routes, city, assignments }
}
