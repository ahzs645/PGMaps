import { bool, distinct, int, list, object, oneOf, text } from '@/lib/jsonGuards'
import { median } from '@/lib/median'

export const regions = ['Coastal', 'Interior', 'Boreal'] as const
export const zones = {
  CWH: { region: 'Coastal', name: 'Coastal Western Hemlock' },
  ESSF: { region: 'Interior', name: 'Engelmann Spruce–Subalpine Fir' },
  ICH: { region: 'Interior', name: 'Interior Cedar–Hemlock' },
  IDF: { region: 'Interior', name: 'Interior Douglas-fir' },
  MS: { region: 'Interior', name: 'Montane Spruce' },
  SBPS: { region: 'Interior', name: 'Sub-Boreal Pine–Spruce' },
  SBS: { region: 'Interior', name: 'Sub-Boreal Spruce' },
  BWBS: { region: 'Boreal', name: 'Boreal White and Black Spruce' },
} as const

export type Zone = keyof typeof zones
export const zoneCodes = Object.keys(zones) as Zone[]
export type Region = (typeof regions)[number]
const forests = ['conifer', 'mixed', 'broadleaf'] as const
export type Forest = (typeof forests)[number]
export const forestLabels = {
  conifer: 'Conifer-dominated',
  mixed: 'Mixed',
  broadleaf: 'Broadleaf-dominated',
  all: 'All forest types',
}
export type Selection = {
  forest: Forest | 'all'
  period: 'shared' | 'full'
  basis: 'interval' | 'unit'
}

export function selectionFrom(forest: string | null, period: string | null, basis: string | null): Selection {
  return {
    forest: forest === 'all' || forest === 'mixed' || forest === 'broadleaf' ? forest : 'conifer',
    period: period === 'full' ? 'full' : 'shared',
    basis: basis === 'unit' ? 'unit' : 'interval',
  }
}

// The observed boreal conifer midpoint range, fixed across all forest selections. The censuses
// at either end of an interval can lie outside it. Never clip an interval or join across a gap.
export const shared = { first: 1979.5, last: 1992 }

export function rates(initial: number, survivors: number, final: number, years: number) {
  const mortality = (100 * Math.log(initial / survivors)) / years
  const recruitment = (100 * Math.log(final / survivors)) / years
  return { mortality, recruitment, turnover: (mortality + recruitment) / 2 }
}

type Measures = ReturnType<typeof rates> & { temperature: number; balance: number }
export type Interval = Measures & {
  unit: string
  sites: number
  area: number
  forest: Forest
  zone: Zone
  region: Region
  cell: number
  start: number
  end: number
  midpoint: number
  initial: number
  survivors: number
  final: number
  basalArea: number
  pest: boolean
}

function finite(value: unknown, name: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Missing or invalid ' + name + '.')
  return value
}

/** Read the published cohort as a whole. Missing rates or climate must never become zero. */
export function readIntervals(input: unknown): Interval[] {
  const units = list(input, 'Study units', 266, 266)
  const ids: string[] = []
  const rows = units.flatMap((item) => {
    const group = object(item, 'Study unit')
    const unit = text(group.unit, 'Unit identifier')
    ids.push(unit)
    const sites = int(group.sites, 'Sites', 1, 1030)
    const area = finite(group.area, 'sampled area')
    if (area < 0.2) throw Error('Insufficient area in ' + unit + '.')
    const zone = oneOf(group.zone, 'Ecological zone', zoneCodes)
    const region = zones[zone].region
    const forest = oneOf(group.forest, 'Forest type', forests)
    const cell = int(group.cell, 'Climate cell', 1, 360 * 720)
    const intervals = list(group.intervals, unit, 20, 2)
    let previousEnd = 0
    return intervals.map((entry) => {
      const row = object(entry, unit)
      const start = int(row.start, 'Start year', Math.max(previousEnd, 1937), 2014)
      const end = int(row.end, 'End year', start + 5, Math.min(start + 20, 2019))
      previousEnd = end
      const initial = int(row.initial, 'Initial stems', 150, Number.MAX_SAFE_INTEGER)
      const survivors = int(row.survivors, 'Surviving stems', 1, initial)
      const final = int(row.final, 'Final stems', survivors, Number.MAX_SAFE_INTEGER)
      const basalArea = finite(row.basalArea, 'initial basal area')
      const temperature = finite(row.temperature, 'temperature')
      const balance = finite(row.balance, 'water balance')
      const pest = bool(row.pest, 'Pest survey overlap')
      const annual = rates(initial, survivors, final, end - start)
      if (annual.mortality >= 10 || basalArea < 10) throw Error('Invalid interval in ' + unit + '.')
      return {
        unit,
        sites,
        area,
        forest,
        zone,
        region,
        cell,
        start,
        end,
        midpoint: (start + end) / 2,
        initial,
        survivors,
        final,
        basalArea,
        temperature,
        balance,
        pest,
        ...annual,
      }
    })
  })
  distinct(ids, 'Repeated study unit.')
  if (rows.length !== 801) throw Error('Incomplete set of census intervals.')
  return rows
}

export function selectedIntervals(rows: readonly Interval[], { forest, period }: Selection) {
  return rows.filter(
    (row) =>
      (forest === 'all' || row.forest === forest) &&
      (period === 'full' || (row.midpoint >= shared.first && row.midpoint <= shared.last)),
  )
}

function medians(rows: readonly Measures[]): Measures {
  if (!rows.length) throw Error('A median requires observations.')
  // All five columns are complete, including real zero recruitment. Take turnover's own median.
  const middle = (key: keyof Measures) => median(rows.map((row) => row[key]))!
  return {
    mortality: middle('mortality'),
    recruitment: middle('recruitment'),
    turnover: middle('turnover'),
    temperature: middle('temperature'),
    balance: middle('balance'),
  }
}

export function summarise(rows: readonly Interval[], basis: Selection['basis']) {
  const groups = new Map<string, Interval[]>()
  for (const row of rows) {
    const group = groups.get(row.unit)
    if (group) group.push(row)
    else groups.set(row.unit, [row])
  }
  const units = [...groups.values()]
  const values = basis === 'unit' ? units.map(medians) : rows
  return {
    units: units.length,
    sites: units.reduce((sum, group) => sum + group[0].sites, 0),
    intervals: rows.length,
    firstSurvey: rows.length ? Math.min(...rows.map((r) => r.start)) : null,
    lastSurvey: rows.length ? Math.max(...rows.map((r) => r.end)) : null,
    cells: new Set(rows.map((row) => row.cell)).size,
    measures: values.length ? medians(values) : null,
  }
}

// Classify each interval before weighting. Some units span both sides of zero.
function interiorByWaterBalance(rows: readonly Interval[], basis: Selection['basis']) {
  const interior = rows.filter((r) => r.region === 'Interior')
  const negative = summarise(
    interior.filter((r) => r.balance < 0),
    basis,
  )
  const nonnegative = summarise(
    interior.filter((r) => r.balance >= 0),
    basis,
  )
  const overlap = negative.units + nonnegative.units - new Set(interior.map((r) => r.unit)).size
  return { negative, nonnegative, overlap }
}

export function analyse(rows: readonly Interval[], selection: Selection) {
  const intervals = selectedIntervals(rows, selection)
  const summariseBy = (matches: (row: Interval) => boolean) => summarise(intervals.filter(matches), selection.basis)
  return {
    intervals,
    totals: summarise(intervals, selection.basis),
    regional: regions.map((region) => ({ region, ...summariseBy((row) => row.region === region) })),
    otherInterior: summarise(
      intervals.filter((r) => r.region === 'Interior'),
      selection.basis === 'interval' ? 'unit' : 'interval',
    ).measures,
    interiorBalance: selection.forest === 'conifer' ? interiorByWaterBalance(intervals, selection.basis) : null,
    byZone: zoneCodes.flatMap((zone) => {
      const group = summariseBy((row) => row.zone === zone)
      return group.measures ? [{ zone, ...group, measures: group.measures }] : []
    }),
  }
}

export type Analysis = ReturnType<typeof analyse>
