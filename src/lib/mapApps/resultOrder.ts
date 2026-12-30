/** The orders of PGMaps Field's list of results. Kept free of DOM and network access. */
import { compareRanks, DEFAULT_FOOD_SORT, FOOD_SORT_OPTIONS, foodRank } from '../../maps/foodmap/listOrder'
import { parseInspectionDate } from '../../maps/foodmap/inspectionTimeline'
import { foodPeriod, foodStats } from './colours'
import type { MapAppId } from './catalogue'
import type { Place } from './places'
import { nearbyRows } from './proximity'

export type ResultOrder = 'original' | 'name' | 'violations' | 'recent' | 'gps' | 'center'

/** Maps whose records arrive in an order of their own (a score, a featured list, a route number), or are reports named by
 * their kind, which a name would only shuffle. Every other list is in its file's order, which means nothing to a reader. */
const ownOrder: ReadonlySet<MapAppId> = new Set([
  'projects',
  'transit',
  'index',
  'density',
  'correlate',
  'walkability',
  'crime',
  'wars',
  'icbc',
  'openLitterMap',
])

export function openingOrder(app: MapAppId): ResultOrder {
  return app === 'food' ? DEFAULT_FOOD_SORT : ownOrder.has(app) ? 'original' : 'name'
}
const nearest: { value: ResultOrder; label: string }[] = [
  { value: 'gps', label: 'Near me' },
  { value: 'center', label: 'Nearest to map centre' },
]
/** The choices for a map, the one it opens on first. `located` is whether its records have a place. */
export function resultOrders(app: MapAppId, located: boolean): { value: ResultOrder; label: string }[] {
  return [
    ...(ownOrder.has(app) ? [{ value: 'original' as const, label: 'Original order' }] : []),
    ...(app === 'food' ? FOOD_SORT_OPTIONS : [{ value: 'name' as const, label: 'Name' }]),
    ...(located ? nearest : []),
  ]
}

// Comparing text by the phone's language takes seconds over 30,000 addresses, so each name is folded once to text that
// plain comparison puts in order: no case or accents, and 9 Avenue before 10 Avenue.
const names = new WeakMap<Place, string>()
function nameKey(place: Place) {
  let key = names.get(place)
  if (key === undefined) {
    key = place.title.trim().toLowerCase()
    // eslint-disable-next-line no-control-regex -- plain ASCII names need no accents removed
    if (/[^\x00-\x7f]/.test(key)) key = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    // A bracket or quote before a name is not part of it.
    key = key.replace(/^[^\p{L}\p{N}]+/u, '')
    key = key.replace(/\d+/g, (digits) => digits.padStart(8, '0'))
    names.set(place, key)
  }
  return key
}
type Row = ReturnType<typeof nearbyRows>[number]
const byName = (a: Row, b: Row) => {
  const [x, y] = [nameKey(a.place), nameKey(b.place)]
  return x < y ? -1 : x > y ? 1 : a.row - b.row
}

/** The results in the chosen order, each with its row in the map's own records, which never move. `domain` is every
 * record of the map, whose dates set the period violations are counted over. */
export function orderedRows(
  places: readonly Place[],
  order: ResultOrder,
  origin?: { lng: number; lat: number },
  domain: Place[] = [...places],
) {
  if (order === 'gps' || order === 'center') return nearbyRows(places, origin)
  const rows = nearbyRows(places)
  if (order === 'original') return rows
  if (order === 'name') return rows.sort(byName)
  const period = order === 'violations' ? foodPeriod(domain) : undefined
  const ranks = new Map(
    rows.map((row) => {
      const counted = period && foodStats(row.place, period)
      let latest = 0
      if (order === 'recent')
        for (const { date } of row.place.facts?.inspections ?? [])
          latest = Math.max(latest, parseInspectionDate(date)?.getTime() || 0)
      return [
        row,
        foodRank(order, {
          inspections: counted?.inspectionCount ?? 0,
          violations: counted?.total ?? 0,
          critical: counted?.critical ?? 0,
          latest,
        }),
      ]
    }),
  )
  return rows.sort((a, b) => compareRanks(ranks.get(a)!, ranks.get(b)!) || byName(a, b))
}
