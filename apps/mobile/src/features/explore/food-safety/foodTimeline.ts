import { buildTimelineBuckets } from '@pgmaps/geo-toolkit/calculations/timeline'
import { foodView, violationWindow, type TimelinePlace } from '@/lib/mapApps/foodView'
import { HAZARD_RATINGS } from '@/lib/mapApps/foodBands'
import type { Place } from '@/lib/mapApps/places'
import {
  criticalViolationsByMonth,
  encodeTimelineMonth,
  findRatingChanges,
  hazardRatingAt,
  inspectionMonthRange,
  ratingChangesByMonth,
  resolveTimelineMonth,
  sameMonth,
  VIOLATION_RATE_SHIFT,
} from '@/maps/foodmap/inspectionTimeline'

export type ChangeDirection = 'all' | 'changed' | 'better' | 'worse'
export type FoodSelection = { date: string; months: number; direction: ChangeDirection }
export const latestFood: FoodSelection = { date: '', months: foodView.months, direction: 'all' }

/** Adapt Field's compact inspection rows once. Each subsequent month uses the same
 * rating changes, bounds, bucket keys and month-end rule as the web timeline. */
export function inspectionHistory(places: Place[]) {
  const records = places.map((place, index) => ({
    index,
    name: place.title,
    hazard_rating: place.dining?.rating ?? 'Unknown',
    inspections: place.facts?.inspections?.map((i) => ({
      date: i.date,
      hazard_rating: HAZARD_RATINGS.find((r) => r === i.rating) ?? 'Unknown',
      critical_violations_count: i.critical ?? 0,
      non_critical_violations_count: i.other ?? 0,
    })),
  }))
  const range = inspectionMonthRange(records)
  if (!range) return
  const changes = findRatingChanges(records)
  const critical = criticalViolationsByMonth(records)
  const counts = ratingChangesByMonth(changes)
  const buckets = buildTimelineBuckets({ ...range, granularity: 'month' }).map((bucket) => ({
    label: bucket.label,
    value: encodeTimelineMonth(bucket.start),
    critical: critical.get(bucket.key) ?? 0,
    changes: counts.get(bucket.key) ?? 0,
  }))
  return { records, changes, buckets, places, range }
}

export function foodAt(history: NonNullable<ReturnType<typeof inspectionHistory>>, selection: FoodSelection) {
  const { records, changes, buckets, places: source, range } = history
  const month = resolveTimelineMonth(selection.date, range)
  const date = encodeTimelineMonth(month)
  const index = buckets.findIndex((bucket) => bucket.value === date)
  const { start: requested, end } = violationWindow(month, selection.months)
  const start = requested && requested > range.start ? requested : range.start
  const earlier = !sameMonth(month, range.end)
  const current = changes.filter((change) => sameMonth(change.date, month))
  const better = current.filter((change) => change.direction === 'better').length
  const affected = new Set(
    current
      .filter((change) => selection.direction === 'changed' || change.direction === selection.direction)
      .map((change) => change.restaurant.index),
  )
  const original = new Map<Place, Place>()
  // A user can choose a historical view, then download the same facilities.
  // Keep the full reports, with the original present-day rating for the wheel.
  const places =
    !earlier && selection.months === foodView.months
      ? source
      : source.map((place, i) => {
          const rating = hazardRatingAt(records[i], end)
          const period = { start, end, rating, label: buckets[index].label }
          const row: TimelinePlace = {
            ...place,
            inspectionPeriod: period,
            detail: place.detail.map((line) =>
              line.startsWith('Hazard rating · ') ? 'Hazard rating · ' + rating + ' · ' + period.label : line,
            ),
          }
          original.set(row, place)
          return row
        })
  return {
    places,
    filtered: selection.direction === 'all' ? places : places.filter((_, i) => affected.has(i)),
    downloadable: (rows: Place[]) => (original.size ? rows.map((p) => original.get(p) ?? p) : rows),
    earlier,
    date,
    index,
    better,
    worse: current.length - better,
    rateShift: start < VIOLATION_RATE_SHIFT,
    webLink(url: string, hazard: boolean) {
      const params = new URLSearchParams()
      if (earlier) params.set('date', date)
      if (selection.months !== foodView.months) params.set('months', String(selection.months))
      if (hazard) params.set('mode', 'hazard')
      const query = params.toString()
      return query ? url + (url.includes('?') ? '&' : '?') + query : url
    },
  }
}
