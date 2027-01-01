import { WINTER_RANGE_SPECIES, WINTER_RANGE_FALLBACK } from '@/lib/mapApps/wildlifeLegend'
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
interface WarsSpeciesSummary {
  name: string
  count: number
}

interface WarsYearSummary {
  year: number
  count: number
}

export interface WarsManifest {
  source: string
  sourcePage: string
  sourceLicense: string
  sourceCitation: string
  coverage: string
  serviceAreas: number[]
  generatedAt: string
  csv: string
  geojson: string
  rows: number
  totalQuantity: number
  yearStart: number | null
  yearEnd: number | null
  species: WarsSpeciesSummary[]
  years: WarsYearSummary[]
  fields: string[]
}

export interface WarsCrashProperties {
  id: string
  accidentDate: string
  year: number
  timeOfKill: string
  nearestTown: string
  species: string
  sex: string
  age: string
  quantity: number
  serviceArea: number
  dataSet: string
  sourceFile: string
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/**
 * Legal Ungulate Winter Range (UWR) polygons, synced from bcdatamapper's BC boundaries output: every
 * designated range in the province. Anything derived from the layer is still reported against the
 * polygons' own footprint, since the scraper can be pointed back at a clip window (see
 * `REGION_BBOX`) and the emitted metadata is what says which of the two you are looking at.
 */
export const WARS_WINTER_RANGE_PATH = '/data/boundaries/BCUWR/ungulate_winter_range.geojson.gz'

const [firstSpecies, ...otherSpecies] = WINTER_RANGE_SPECIES
export const WINTER_RANGE_SOURCE_COLOR: ExpressionSpecification = [
  'match',
  ['slice', ['upcase', ['to-string', ['get', 'SPECIES_1']]], 0, 6],
  firstSpecies.code,
  firstSpecies.color,
  ...otherSpecies.flatMap(({ code, color }) => [code, color]),
  WINTER_RANGE_FALLBACK.color,
]

/**
 * Month (0-11) read from the ISO date string. Parsing via `new Date()` and
 * `getMonth()` would shift first-of-month records into the previous month in
 * timezones west of UTC, so the string is the source of truth.
 */
export function getAccidentMonth(properties: Pick<WarsCrashProperties, 'accidentDate'>): number | null {
  const match = /^\d{4}-(\d{2})/.exec(properties.accidentDate ?? '')
  if (!match) return null
  const month = Number(match[1]) - 1
  return month >= 0 && month <= 11 ? month : null
}

/** Both charts retain the distribution along their own axis while filtering the other. */
export function warsInMonths<T>(rows: T[], months: readonly number[], monthOf: (row: T) => number | null) {
  return months.length
    ? rows.filter((row) => {
        const month = monthOf(row)
        return month != null && months.includes(month)
      })
    : rows
}
export function warsMonthly<T>(rows: readonly T[], monthOf: (row: T) => number | null) {
  const counts = new Array<number>(12).fill(0)
  for (const row of rows) {
    const month = monthOf(row)
    if (month != null) counts[month] += 1
  }
  return counts
}
export function warsYearly<T>(rows: readonly T[], yearOf: (row: T) => number) {
  const counts = new Map<number, number>()
  for (const row of rows) {
    const year = yearOf(row)
    if (Number.isFinite(year) && year > 0) counts.set(year, (counts.get(year) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => a.year - b.year)
}
export function warsRecentStart(yearEnd: number | null) {
  return yearEnd == null ? null : yearEnd - 9
}
