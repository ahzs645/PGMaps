import type { Restaurant, HazardRating } from './types'
import { diningCategory, type RouletteCategory } from './dining'
import { getHazardRating } from './hazard'

// Parse both source formats explicitly so Hermes and browsers use the same local calendar.
function inspectionTime(value: string | undefined) {
  if (!value) return null
  const short = /^(\d{1,2})-(\w{3})-(\d{4})/.exec(value)
  const long = /^(\w+)\s+(\d{1,2}),\s+(\d{4})/.exec(value)
  const month = short?.[2] ?? long?.[1]
  if (!month) return null
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(
    month.slice(0, 3),
  )
  if (m < 0) return null
  const day = Number(short?.[1] ?? long?.[2])
  const date = new Date(Number(short?.[3] ?? long?.[3]), m, day)
  return date.getMonth() === m ? date.getTime() : null
}

export type DiningFacts = {
  category: RouletteCategory | null
  rating: HazardRating
  inspections: { at: number | null; violations: number }[]
}

export function diningFacts(restaurant: Restaurant): DiningFacts {
  return {
    category: diningCategory(restaurant),
    rating: getHazardRating(restaurant),
    inspections: (restaurant.inspections ?? []).map((inspection) => ({
      at: inspectionTime(inspection.date || inspection.inspection_date),
      violations: inspection.violations?.length ?? 0,
    })),
  }
}

export function violationsSince(inspections: DiningFacts['inspections'], months: number, now = new Date()) {
  const cutoff = new Date(now)
  cutoff.setMonth(cutoff.getMonth() - months)
  return inspections.reduce(
    (total, i) => total + (!months || (i.at !== null && i.at >= cutoff.getTime()) ? i.violations : 0),
    0,
  )
}

export function countViolationsInPeriod(restaurant: Restaurant, months: number) {
  return violationsSince(diningFacts(restaurant).inspections, months)
}
