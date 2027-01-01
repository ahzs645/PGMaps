/** The records behind the scrubbers, shaped once from files other PGMaps pages already read. */
import type { Restaurant } from '@/maps/foodmap/types'
import { inspectionDate } from '@/maps/foodmap/inspectionTimeline'
import type { DroughtTimeSeriesRecord } from '@/maps/drought/types'
import { MONTHS } from './dates'

// ------ food inspections by month -------------------------------------------

export interface InspectionPlace {
  id: string
  name: string
  lng: number
  lat: number
  /** Inspections before each month: a window's count is one difference, which a paint expression can take. */
  before: number[]
  /** Inspections in each month of the year, over every year. */
  season: number[]
}

export interface MonthlyRecord {
  firstYear: number
  /** Month of the year (0 to 11) of the first entry. */
  firstMonth: number
  inspections: number[]
  critical: number[]
  places: InspectionPlace[]
}

export interface DatedInspection {
  month: number
  day: number
  dayOfYear: number
  name: string
  lng: number
  lat: number
  critical: number
  rating: string
}

const located = (place: Restaurant) =>
  Number.isFinite(place.latitude) && Number.isFinite(place.longitude) && !!place.latitude && !!place.longitude

export function monthlyRecord(restaurants: readonly Restaurant[]): MonthlyRecord | null {
  const dated = restaurants
    .filter(located)
    .map((place) => ({
      place,
      visits: (place.inspections ?? []).flatMap((inspection) => {
        const date = inspectionDate(inspection)
        return date
          ? [{ at: date.getFullYear() * 12 + date.getMonth(), critical: inspection.critical_violations_count || 0 }]
          : []
      }),
    }))
    .filter(({ visits }) => visits.length)
  if (!dated.length) return null
  const all = dated.flatMap(({ visits }) => visits)
  const first = Math.min(...all.map((visit) => visit.at))
  const count = Math.max(...all.map((visit) => visit.at)) - first + 1
  const inspections = Array<number>(count).fill(0)
  const critical = Array<number>(count).fill(0)
  for (const visit of all) {
    inspections[visit.at - first]++
    critical[visit.at - first] += visit.critical
  }
  return {
    firstYear: Math.floor(first / 12),
    firstMonth: first % 12,
    inspections,
    critical,
    places: dated.map(({ place, visits }, index) => {
      const before = Array<number>(count + 1).fill(0)
      const season = Array<number>(12).fill(0)
      for (const { at } of visits) {
        before[at - first + 1]++
        season[at % 12]++
      }
      for (let i = 1; i <= count; i++) before[i] += before[i - 1]
      return { id: String(index), name: place.name, lng: place.longitude!, lat: place.latitude!, before, season }
    }),
  }
}

/** The latest calendar year with an inspection in all twelve months, or the latest year there is. */
export function fullestLatestYear(record: MonthlyRecord) {
  const total = record.inspections.length
  for (
    let year = record.firstYear + Math.floor((record.firstMonth + total - 1) / 12);
    year >= record.firstYear;
    year--
  ) {
    const start = (year - record.firstYear) * 12 - record.firstMonth
    if (start < 0 || start + 12 > total) continue
    if (record.inspections.slice(start, start + 12).every((count) => count > 0)) return year
  }
  return record.firstYear + Math.floor((record.firstMonth + total - 1) / 12)
}

export function inspectionsIn(restaurants: readonly Restaurant[], year: number): DatedInspection[] {
  return restaurants
    .filter(located)
    .flatMap((place) =>
      (place.inspections ?? []).flatMap((inspection) => {
        const date = inspectionDate(inspection)
        if (!date || date.getFullYear() !== year) return []
        const [month, day] = [date.getMonth(), date.getDate()]
        return [
          {
            month,
            day,
            dayOfYear: Math.round((Date.UTC(year, month, day) - Date.UTC(year, 0, 1)) / 864e5),
            name: place.name,
            lng: place.longitude!,
            lat: place.latitude!,
            critical: inspection.critical_violations_count || 0,
            rating: inspection.hazard_rating,
          },
        ]
      }),
    )
    .sort((a, b) => a.dayOfYear - b.dayOfYear || a.name.localeCompare(b.name))
}

/** One year's inspections, with the days, months and tick order the single-mark scrubbers walk through. */
export interface YearOfRecords {
  year: number
  items: DatedInspection[]
  /** Items in each of the twelve months. */
  busy: number[]
  days: { month: number; day: number; dayOfYear: number; first: number; count: number; opensMonth: boolean }[]
  dayOf: number[]
  /** The first day entry of each month. */
  monthDay: number[]
  daysInYear: number
}

export function yearOfRecords(year: number, items: DatedInspection[]): YearOfRecords {
  const busy = Array<number>(12).fill(0)
  const days: YearOfRecords['days'] = []
  const dayOf: number[] = []
  items.forEach((item, index) => {
    busy[item.month]++
    const last = days.at(-1)
    if (last?.dayOfYear === item.dayOfYear) last.count++
    else
      days.push({
        month: item.month,
        day: item.day,
        dayOfYear: item.dayOfYear,
        first: index,
        count: 1,
        opensMonth: last?.month !== item.month,
      })
    dayOf[index] = days.length - 1
  })
  const monthDay = MONTHS.map((_, month) => {
    const at = days.findIndex((day) => day.month >= month)
    return at < 0 ? days.length - 1 : at
  })
  return {
    year,
    items,
    busy,
    days,
    dayOf,
    monthDay,
    daysInYear: Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 864e5),
  }
}

// ------ B.C. drought reports ------------------------------------------------

export interface DroughtReport {
  date: string
  /** Each basin's level that day; null where the report gives none. */
  levels: Record<string, number | null>
  /** Basins at level 3 or higher. */
  dry: number
}

/** One entry for each date a report begins, with every basin's level in force that day. */
export function droughtReports(records: readonly DroughtTimeSeriesRecord[]): DroughtReport[] {
  const byBasin = new Map<string, { start: string; end: string; level: number | null }[]>()
  const dates = new Set<string>()
  for (const record of records) {
    if (!record.startDate) continue
    dates.add(record.startDate)
    const list = byBasin.get(record.basinId) ?? []
    list.push({ start: record.startDate, end: record.endDate ?? record.startDate, level: record.droughtLevel })
    byBasin.set(record.basinId, list)
  }
  return [...dates].sort().map((date) => {
    const levels: DroughtReport['levels'] = {}
    let dry = 0
    for (const [basin, list] of byBasin) {
      const inForce = list.filter((entry) => entry.start <= date && entry.end >= date)
      if (!inForce.length) continue
      const latest = inForce.reduce((a, b) => (b.start >= a.start ? b : a))
      levels[basin] = latest.level
      if ((latest.level ?? 0) >= 3) dry++
    }
    return { date, levels, dry }
  })
}
