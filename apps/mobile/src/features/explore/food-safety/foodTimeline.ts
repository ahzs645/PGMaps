import { TIMELINE_MONTH_LABELS } from '@pgmaps/geo-toolkit/calculations/timeline'
import { foodView, violationWindow, type TimelinePlace } from '@/lib/mapApps/foodView'
import { HAZARD_RATINGS } from '@/lib/mapApps/foodBands'
import { writeFoodLink } from '@/lib/mapApps/mapLinks'
import { dayOf, TO_DATE } from '@/lib/mapApps/mapTimelines'
import type { Place } from '@/lib/mapApps/places'
import { withParams } from '../../../maps/mapLink'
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
/** `date` is '' for the latest month. The window is read closed or open, as on the web. */
export type FoodSelection = { date: string; window: number; direction: ChangeDirection }
export const latestFood: FoodSelection = { date: '', window: foodView.months, direction: 'all' }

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
  return {
    records,
    changes,
    places,
    range,
    days: { from: dayOf(range.start), to: dayOf(range.end) },
    critical: criticalViolationsByMonth(records),
    changesByMonth: ratingChangesByMonth(changes),
  }
}

const monthLabel = (month: Date) => TIMELINE_MONTH_LABELS[month.getMonth()] + ' ' + month.getFullYear()

export function foodAt(history: NonNullable<ReturnType<typeof inspectionHistory>>, selection: FoodSelection) {
  const { records, changes, places: source, range } = history
  const month = resolveTimelineMonth(selection.date, range)
  const date = encodeTimelineMonth(month)
  const months = selection.window === TO_DATE ? 0 : selection.window
  const { start: requested, end } = violationWindow(month, months)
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
    !earlier && selection.window === foodView.months
      ? source
      : source.map((place, i) => {
          const rating = hazardRatingAt(records[i], end)
          const period = { start, end, rating, label: monthLabel(month) }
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
    month: monthLabel(month),
    better,
    worse: current.length - better,
    rateShift: start < VIOLATION_RATE_SHIFT,
    webLink: (url: string, hazard: boolean) =>
      withParams(url, (params) => writeFoodLink(params, { date: earlier ? date : '', months, hazard })),
  }
}
