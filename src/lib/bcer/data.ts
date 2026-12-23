// BCER well data: filters, units and per-well analytics, ported from the BCER Data Viewer
// (ahzs645/BCER, apps/web/src/lib/static-data.ts, pages/WellDetailPage.tsx,
// components/WellAnalytics.tsx). Keep this file free of DOM and network access.

import type {
  BcerCalendarYearPoint,
  BcerExplorerWell,
  BcerFiscalYearPoint,
  BcerGasAnalysis,
  BcerGasUnit,
  BcerLiquidUnit,
  BcerOrientationFilter,
  BcerProductionExplorer,
  BcerProductionPoint,
  BcerRecord,
  BcerSort,
  BcerWell,
  BcerWellDetail,
} from './types'

/** The BCER Data Viewer's static export. CORS is open; every file is plain gzip. */
export const BCER_DATA_BASE = 'https://projects.ahmadjalil.com/BCER/data'
/** The original viewer, credited and linked from the page. */
export const BCER_VIEWER_URL = 'https://projects.ahmadjalil.com/BCER/'

/** 1 000 m³ of gas is 35.3147 thousand cubic feet (MCF). */
export const MCF_PER_KM3 = 35.3147

export const GAS_UNIT_LABELS: Record<BcerGasUnit, string> = {
  km3: '000 m³',
  mcf: 'MCF',
  kmcf: '000 MCF',
}

export const GAS_UNIT_OPTIONS: Array<{ value: BcerGasUnit; label: string }> = [
  { value: 'km3', label: '000 m³' },
  { value: 'mcf', label: 'MCF' },
  { value: 'kmcf', label: '000 MCF' },
]

export function liquidUnit(unit: BcerGasUnit): BcerLiquidUnit {
  return unit === 'km3' ? 'm3' : 'bbl'
}

export const LIQUID_UNIT_LABELS: Record<BcerLiquidUnit, string> = { m3: 'm³', bbl: 'bbl' }

/** Converts a volume in 000 m³ (the source's base unit) to the chosen gas unit. */
export function convertGas(valueKm3: number | null | undefined, unit: BcerGasUnit): number | null {
  if (valueKm3 == null || !Number.isFinite(valueKm3)) return null
  if (unit === 'mcf') return valueKm3 * MCF_PER_KM3
  if (unit === 'kmcf') return (valueKm3 * MCF_PER_KM3) / 1000
  return valueKm3
}

export function isHorizontal(orientation: string | null | undefined): boolean {
  return (orientation ?? '').trim().toUpperCase().startsWith('H')
}

export function orientationLabel(orientation: string | null | undefined): 'Horizontal' | 'Vertical' {
  return isHorizontal(orientation) ? 'Horizontal' : 'Vertical'
}

export function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

export function wellTitle(well: Pick<BcerWell, 'waNum' | 'wellName'>): string {
  return cleanText(well.wellName) || `WA ${well.waNum}`
}

export function hasLocation(well: Pick<BcerWell, 'surfLat' | 'surfLon'>): boolean {
  return (
    typeof well.surfLat === 'number' &&
    typeof well.surfLon === 'number' &&
    Number.isFinite(well.surfLat) &&
    Number.isFinite(well.surfLon)
  )
}

// ---- Formatting ----

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatValue(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('en-CA', { maximumFractionDigits }).format(value)
}

/** YYYYMM as "Mar 2021". */
export function formatMonth(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const year = Math.floor(value / 100)
  const month = value % 100
  if (year < 1800) return '—'
  if (month < 1 || month > 12) return String(year)
  return `${MONTHS[month - 1]} ${year}`
}

/** YYYYMMDD as "2021-03-05"; YYYYMM as "2021-03". Anything else is shown as given. */
export function formatDateCode(value: number | string | null | undefined): string {
  if (value == null || value === '') return '—'
  const text = String(value)
  if (/^\d{8}$/.test(text)) return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
  if (/^\d{6}$/.test(text)) return `${text.slice(0, 4)}-${text.slice(4, 6)}`
  return text
}

/** A source column name ("casing_shoe_depth") as a heading ("Casing shoe depth"). */
export function humanizeKey(key: string): string {
  const words = key.replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A source cell for display: dates by their column name, numbers grouped, blanks as a dash. */
export function formatCell(key: string, value: number | string | null | undefined): string {
  if (value == null || value === '') return '—'
  if (key.includes('date')) return formatDateCode(value)
  if (key.endsWith('_mon') || key.includes('period')) return formatDateCode(value)
  // Identifiers (WA numbers, codes, sequence numbers, years) are not quantities: no grouping.
  if (key === 'wa' || /(_num|_code|_seq|_order|_year|^position)$/.test(key)) return String(value)
  if (typeof value === 'number') return formatValue(value)
  if (/^-?\d+(\.\d+)?$/.test(value)) return formatValue(Number(value))
  return value
}

/** "YYYY-MM" (a month input's value) as the source's YYYYMM, or undefined. */
export function monthInputToCode(value: string): number | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim())
  return match ? Number(match[1]) * 100 + Number(match[2]) : undefined
}

// ---- Search filters ----

export interface BcerWellFilters {
  text: string
  waFrom: string
  waTo: string
  operator: string
  uwi: string
  area: string
  formation: string
  /** Months as "YYYY-MM". */
  spudFrom: string
  spudTo: string
  rigRelFrom: string
  rigRelTo: string
  firstProdFrom: string
  firstProdTo: string
  orientation: BcerOrientationFilter
  producingOnly: boolean
  sort: BcerSort
}

export const EMPTY_FILTERS: BcerWellFilters = {
  text: '',
  waFrom: '',
  waTo: '',
  operator: '',
  uwi: '',
  area: 'all',
  formation: 'all',
  spudFrom: '',
  spudTo: '',
  rigRelFrom: '',
  rigRelTo: '',
  firstProdFrom: '',
  firstProdTo: '',
  orientation: 'all',
  producingOnly: false,
  sort: 'high3YrProd',
}

/** Filters that narrow the list (everything but the sort order). */
export function activeFilterCount(filters: BcerWellFilters): number {
  let count = 0
  for (const key of Object.keys(EMPTY_FILTERS) as Array<keyof BcerWellFilters>) {
    if (key === 'sort') continue
    if (filters[key] !== EMPTY_FILTERS[key]) count += 1
  }
  return count
}

/**
 * Case-insensitive "contains". As in the BCER workbook, `%` or `*` match any run of characters,
 * so "NIG%CREEK" finds both "NIG CREEK" and "NIGCREEK".
 */
export function textMatcher(rawTerm: string): (value: string | null | undefined) => boolean {
  const term = rawTerm.trim().toLowerCase()
  if (!term) return () => true
  if (term.includes('%') || term.includes('*')) {
    const pattern = new RegExp(term.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[%*]/g, '.*'))
    return (value) => (value ? pattern.test(value.toLowerCase()) : false)
  }
  return (value) => (value ? value.toLowerCase().includes(term) : false)
}

function numberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

function inMonthRange(value: number | null, from: string, to: string): boolean {
  const lower = monthInputToCode(from)
  const upper = monthInputToCode(to)
  if (lower === undefined && upper === undefined) return true
  if (value == null) return false
  return (lower === undefined || value >= lower) && (upper === undefined || value <= upper)
}

export function filterWells(wells: readonly BcerWell[], filters: BcerWellFilters): BcerWell[] {
  const text = textMatcher(filters.text)
  const operator = textMatcher(filters.operator)
  const uwi = textMatcher(filters.uwi)
  const waFrom = numberOrUndefined(filters.waFrom)
  const waTo = numberOrUndefined(filters.waTo)
  const textTerm = filters.text.trim()
  const textWa = /^\d+$/.test(textTerm) ? Number(textTerm) : undefined

  return wells.filter((well) => {
    if (textTerm && !(text(well.wellName) || (textWa !== undefined && well.waNum === textWa))) return false
    if (waFrom !== undefined && well.waNum < waFrom) return false
    if (waTo !== undefined && well.waNum > waTo) return false
    if (filters.operator.trim() && !(operator(well.operator) || operator(well.operatorAbbr))) return false
    if (filters.uwi.trim() && !(well.uwiList ?? []).some((value) => uwi(value))) return false
    if (filters.area !== 'all' && cleanText(well.areaDesc) !== filters.area) return false
    if (filters.formation !== 'all' && cleanText(well.formDesc) !== filters.formation) return false
    if (!inMonthRange(well.spudMon, filters.spudFrom, filters.spudTo)) return false
    if (!inMonthRange(well.rigRelMon, filters.rigRelFrom, filters.rigRelTo)) return false
    if (!inMonthRange(well.firstProdMon, filters.firstProdFrom, filters.firstProdTo)) return false
    if (filters.orientation === 'horizontal' && !isHorizontal(well.orientation)) return false
    if (filters.orientation === 'vertical' && isHorizontal(well.orientation)) return false
    if (filters.producingOnly && !(well.gasProd5Yr > 0)) return false
    return true
  })
}

export function sortWells(wells: readonly BcerWell[], sort: BcerSort): BcerWell[] {
  const sorted = [...wells]
  switch (sort) {
    case 'high5YrProd':
      return sorted.sort((a, b) => b.gasProd5Yr - a.gasProd5Yr || b.waNum - a.waNum)
    case 'highestWa':
      return sorted.sort((a, b) => b.waNum - a.waNum)
    case 'lowestWa':
      return sorted.sort((a, b) => a.waNum - b.waNum)
    default:
      return sorted.sort((a, b) => b.gasProd3Yr - a.gasProd3Yr || b.waNum - a.waNum)
  }
}

export const SORT_OPTIONS: Array<{ value: BcerSort; label: string }> = [
  { value: 'high3YrProd', label: 'Highest 3-yr gas' },
  { value: 'high5YrProd', label: 'Highest 5-yr gas' },
  { value: 'highestWa', label: 'Newest WA number' },
  { value: 'lowestWa', label: 'Oldest WA number' },
]

/** Distinct values with counts, most common first, e.g. the area dropdown. */
export function valueCounts(values: Iterable<string | null | undefined>): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>()
  for (const raw of values) {
    const value = cleanText(raw)
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

// ---- Production series in the chosen unit ----

function pick<T>(unit: BcerGasUnit, km3: T, mcf: T, kmcf: T): T {
  return unit === 'mcf' ? mcf : unit === 'kmcf' ? kmcf : km3
}

export function monthlyGas(point: BcerProductionPoint, unit: BcerGasUnit): number | null {
  return pick(unit, point.gasVolumeKm3, point.gasVolumeMcf, point.gasVolumeKmcf)
}

export function monthlyDaily(point: BcerProductionPoint, unit: BcerGasUnit): number | null {
  return pick(unit, point.avgDailyKm3, point.avgDailyMcf, point.avgDailyKmcf)
}

export function yearlyGas(row: BcerFiscalYearPoint | BcerCalendarYearPoint, unit: BcerGasUnit): number | null {
  return pick(unit, row.gasKm3, row.gasMcf, row.gasKmcf)
}

export function yearlyDaily(row: BcerFiscalYearPoint | BcerCalendarYearPoint, unit: BcerGasUnit): number | null {
  return pick(unit, row.avgDailyKm3, row.avgDailyMcf, row.avgDailyKmcf)
}

export function oil(row: BcerFiscalYearPoint, unit: BcerGasUnit): number | null {
  return liquidUnit(unit) === 'm3' ? row.oilM3 : row.oilBbl
}

export function condensate(row: BcerFiscalYearPoint, unit: BcerGasUnit): number | null {
  return liquidUnit(unit) === 'm3' ? row.condensateM3 : row.condensateBbl
}

/** Days on production = volume / average daily volume, both in 000 m³. */
export function daysOnProduction(gasKm3: number | null, avgDailyKm3: number | null): number | null {
  if (gasKm3 == null || avgDailyKm3 == null || avgDailyKm3 === 0) return null
  return gasKm3 / avgDailyKm3
}

/** The last fiscal year with any reported volume. */
export function latestFiscalYear(rows: readonly BcerFiscalYearPoint[]): BcerFiscalYearPoint | null {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]
    // A year of zeros or blanks is no production: the export pads the series past the last real year.
    if ([row.gasKm3, row.oilM3, row.condensateM3, row.avgDailyKm3].some((value) => value != null && value !== 0))
      return row
  }
  return null
}

// ---- Source records ----

export function numericField(row: BcerRecord | null | undefined, key: string): number | null {
  const value = row?.[key]
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

export function textField(row: BcerRecord | null | undefined, key: string): string | null {
  const value = row?.[key]
  return value == null || value === '' ? null : String(value)
}

const FRAC_TYPES = ['co2', 'slh', 'slw', 'dgl', 'nes'] as const

/** The workbook's "Num Frac's Reported": the per-type counts of the FRAC_Summary sheet, summed. */
export function fracsReported(summary: readonly BcerRecord[]): number | null {
  const row = summary[0]
  if (!row) return null
  let total = 0
  let any = false
  for (const type of FRAC_TYPES) {
    const value = numericField(row, `num_${type}_fracs`)
    if (value !== null) {
      total += value
      any = true
    }
  }
  return any ? total : null
}

export function fracTypeRows(summary: readonly BcerRecord[]): BcerRecord[] {
  const row = summary[0]
  if (!row) return []
  return FRAC_TYPES.map((type) => {
    const count = numericField(row, `num_${type}_fracs`)
    const tonnes = numericField(row, `${type}_tonnes`)
    return {
      frac_type: type.toUpperCase(),
      count,
      average_tonnes: count && tonnes !== null && count > 0 ? tonnes / count : null,
    }
  }).filter((item) => item.count !== null || item.average_tonnes !== null)
}

export interface PayZoneSummary {
  topDepth: number | null
  payType: string | null
  porosity: [number | null, number | null]
  saturation: [number | null, number | null]
  lithology: string | null
}

function range(rows: readonly BcerRecord[], key: string): [number | null, number | null] {
  let max: number | null = null
  let min: number | null = null
  for (const row of rows) {
    const value = numericField(row, key)
    if (value === null) continue
    max = max === null ? value : Math.max(max, value)
    min = min === null ? value : Math.min(min, value)
  }
  return [max, min]
}

/** The deepest pay zone, with porosity and saturation ranges over every zone. */
export function payZoneSummary(rows: readonly BcerRecord[]): PayZoneSummary | null {
  let deepest: BcerRecord | null = null
  for (const row of rows) {
    const depth = numericField(row, 'meas_top_pay_depth')
    if (depth === null) continue
    if (!deepest || depth > (numericField(deepest, 'meas_top_pay_depth') ?? -Infinity)) deepest = row
  }
  if (!deepest) return null
  return {
    topDepth: numericField(deepest, 'meas_top_pay_depth'),
    payType: textField(deepest, 'pay_type'),
    porosity: range(rows, 'porosity'),
    saturation: range(rows, 'saturation'),
    lithology: textField(deepest, 'lithology'),
  }
}

// ---- Gas analysis ----

export const GAS_ANALYSIS_LABELS: Record<string, string> = {
  sample_date: 'Sample date',
  sample_order: 'Sample #',
  h2_fractn: 'H₂',
  helium_fractn: 'Helium',
  co2_fractn: 'CO₂',
  h2s_fractn: 'H₂S',
  n2_fractn: 'N₂',
  c1_fractn: 'C1',
  c2_fractn: 'C2',
  c3_fractn: 'C3',
  ic4_fractn: 'iC4',
  nc4_fractn: 'nC4',
  ic5_fractn: 'iC5',
  nc5_fractn: 'nC5',
  c6_fractn: 'C6',
  c7_fractn: 'C7',
  c8_fractn: 'C8',
  c9_fractn: 'C9',
  c10_fractn: 'C10',
  c6_to_c10_fractn: 'C6–C10',
  c5_ml_mol: 'C5 (mL/mol)',
  molclr_wt_of_c7: 'MW C7+',
  molclr_wt_of_gas: 'MW gas',
}

/** One sample as a source-style record, so the gas tables share the record table. */
export function gasRecord(row: BcerGasAnalysis): BcerRecord {
  return {
    sample_date: row.sampleDate,
    sample_order: row.sampleOrder,
    h2_fractn: row.h2Fractn,
    helium_fractn: row.heliumFractn,
    co2_fractn: row.co2Fractn,
    h2s_fractn: row.h2sFractn,
    n2_fractn: row.n2Fractn,
    c1_fractn: row.c1Fractn,
    c2_fractn: row.c2Fractn,
    c3_fractn: row.c3Fractn,
    ic4_fractn: row.ic4Fractn,
    nc4_fractn: row.nc4Fractn,
    ic5_fractn: row.ic5Fractn,
    nc5_fractn: row.nc5Fractn,
    c6_fractn: row.c6Fractn,
    c7_fractn: row.c7Fractn,
    c8_fractn: row.c8Fractn,
    c9_fractn: row.c9Fractn,
    c10_fractn: row.c10Fractn,
    c6_to_c10_fractn: row.c6ToC10Fractn,
    c5_ml_mol: row.c5MlMol,
    molclr_wt_of_c7: row.molclrWtOfC7,
    molclr_wt_of_gas: row.molclrWtOfGas,
  }
}

export function latestGasSample(rows: readonly BcerGasAnalysis[]): BcerGasAnalysis | null {
  const dated = rows.filter((row) => row.sampleDate !== null)
  if (!dated.length) return rows[0] ?? null
  return dated.reduce((latest, row) => (Number(row.sampleDate) > Number(latest.sampleDate) ? row : latest))
}

export interface GasComponent {
  component: string
  value: number
  color: string
}

export function gasComposition(sample: BcerGasAnalysis | null): GasComponent[] {
  if (!sample) return []
  const rows: Array<{ component: string; value: number | null; color: string }> = [
    { component: 'Methane C1', value: sample.c1Fractn, color: '#10b981' },
    { component: 'Ethane C2', value: sample.c2Fractn, color: '#06b6d4' },
    { component: 'Propane C3', value: sample.c3Fractn, color: '#f59e0b' },
    { component: 'Butanes C4', value: (sample.ic4Fractn ?? 0) + (sample.nc4Fractn ?? 0), color: '#eab308' },
    { component: 'Pentanes C5', value: (sample.ic5Fractn ?? 0) + (sample.nc5Fractn ?? 0), color: '#ef4444' },
    { component: 'C6–C10', value: sample.c6ToC10Fractn, color: '#f97316' },
    { component: 'CO₂', value: sample.co2Fractn, color: '#94a3b8' },
    { component: 'N₂', value: sample.n2Fractn, color: '#8b5cf6' },
    { component: 'H₂S', value: sample.h2sFractn, color: '#dc2626' },
    { component: 'Helium', value: sample.heliumFractn, color: '#22d3ee' },
  ]
  return rows.filter((row): row is GasComponent => row.value !== null && row.value > 0)
}

/** The BCER viewer's screening flags for a sample (mole fractions). */
export function gasFlags(sample: BcerGasAnalysis | null): string[] {
  if (!sample) return []
  const flags: string[] = []
  if ((sample.h2sFractn ?? 0) >= 0.0001) flags.push('H₂S present')
  if ((sample.co2Fractn ?? 0) >= 0.02) flags.push('High CO₂')
  if ((sample.heliumFractn ?? 0) >= 0.001) flags.push('Helium-rich signal')
  if ((sample.c1Fractn ?? 0) >= 0.85 && (sample.c6ToC10Fractn ?? 0) < 0.01) flags.push('Dry gas profile')
  if ((sample.c6ToC10Fractn ?? 0) >= 0.02 || (sample.c5MlMol ?? 0) > 20) flags.push('Liquids-rich signal')
  return flags
}

export function gasExtremes(rows: readonly BcerGasAnalysis[]): BcerRecord[] {
  const values = (select: (row: BcerGasAnalysis) => number | null) =>
    rows.map(select).filter((value): value is number => value !== null)
  const co2 = values((row) => row.co2Fractn)
  const h2s = values((row) => row.h2sFractn)
  if (!co2.length && !h2s.length) return []
  return [
    {
      co2_max: co2.length ? Math.max(...co2) : null,
      co2_min: co2.length ? Math.min(...co2) : null,
      h2s_max: h2s.length ? Math.max(...h2s) : null,
      h2s_min: h2s.length ? Math.min(...h2s) : null,
    },
  ]
}

// ---- Decline and peers ----

export interface DeclineMetrics {
  peak: { month: number; value: number } | null
  month12: number | null
  month24: number | null
  /** Month 12 as a percentage of the peak month. */
  retention12: number | null
  decline12: number | null
  cum6: number | null
  cum12: number | null
  cum24: number | null
  cum36: number | null
}

function cumulative(values: ReadonlyArray<number | null>, months: number): number | null {
  const finite = values.slice(0, months).filter((value): value is number => value !== null && Number.isFinite(value))
  return finite.length ? finite.reduce((sum, value) => sum + value, 0) : null
}

/** Months counted from first production (month 1), in 000 m³. */
export function declineMetrics(series: readonly BcerProductionPoint[]): DeclineMetrics {
  const values = series.map((point) => point.gasVolumeKm3)
  let peak: DeclineMetrics['peak'] = null
  values.forEach((value, index) => {
    if (value !== null && Number.isFinite(value) && (!peak || value > peak.value)) peak = { month: index + 1, value }
  })
  const month12 = values[11] ?? null
  const peakValue = (peak as DeclineMetrics['peak'])?.value ?? 0
  const retention12 = peakValue > 0 && month12 !== null ? (month12 / peakValue) * 100 : null
  return {
    peak,
    month12,
    month24: values[23] ?? null,
    retention12,
    decline12: retention12 === null ? null : 100 - retention12,
    cum6: cumulative(values, 6),
    cum12: cumulative(values, 12),
    cum24: cumulative(values, 24),
    cum36: cumulative(values, 36),
  }
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = cleanText(a).toLowerCase()
  return Boolean(left && left === cleanText(b).toLowerCase())
}

/** Share of peers at or below the value, 0–100; null without a value or peers. */
export function percentile(value: number | null | undefined, peers: ReadonlyArray<number | null | undefined>) {
  if (value == null || !Number.isFinite(value)) return null
  const finite = peers.filter((peer): peer is number => typeof peer === 'number' && Number.isFinite(peer))
  if (!finite.length) return null
  return (finite.filter((peer) => peer <= value).length / finite.length) * 100
}

/** Wells in the same area and formation, or the formation alone when that leaves fewer than 8. */
export function peerSet(overview: BcerWell, wells: readonly BcerWell[]): { rows: BcerWell[]; label: string } {
  const others = wells.filter((well) => well.waNum !== overview.waNum)
  const areaFormation = others.filter(
    (well) => sameText(well.areaDesc, overview.areaDesc) && sameText(well.formDesc, overview.formDesc),
  )
  if (areaFormation.length >= 8) {
    return { rows: areaFormation, label: `${cleanText(overview.areaDesc)} / ${cleanText(overview.formDesc)}` }
  }
  return {
    rows: others.filter((well) => sameText(well.formDesc, overview.formDesc)),
    label: cleanText(overview.formDesc) || 'formation',
  }
}

function similarityScore(target: BcerWell, candidate: BcerWell): number {
  if (candidate.waNum === target.waNum) return -Infinity
  let score = 0
  if (sameText(candidate.areaDesc, target.areaDesc)) score += 35
  if (sameText(candidate.formDesc, target.formDesc)) score += 35
  if (isHorizontal(candidate.orientation) === isHorizontal(target.orientation)) score += 12
  if (candidate.operatorId && candidate.operatorId === target.operatorId) score += 10
  if (candidate.firstProdMon && target.firstProdMon) {
    score += Math.max(0, 8 - Math.abs(candidate.firstProdMon - target.firstProdMon) / 12)
  }
  if (target.gasProd3Yr > 0 && candidate.gasProd3Yr > 0) {
    score +=
      (Math.min(candidate.gasProd3Yr, target.gasProd3Yr) / Math.max(candidate.gasProd3Yr, target.gasProd3Yr)) * 12
  }
  return score
}

/** The eight wells most like this one: area, formation, orientation, operator, timing and output. */
export function similarWells(target: BcerWell, wells: readonly BcerWell[], limit = 8) {
  return wells
    .map((well) => ({ well, score: similarityScore(target, well) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.well.gasProd3Yr - a.well.gasProd3Yr)
    .slice(0, limit)
}

export function operatorLeaders(wells: readonly BcerWell[], limit = 6) {
  const grouped = new Map<number, { operatorId: number; operator: string; count: number; gas: number }>()
  for (const well of wells) {
    if (!well.operatorId || !well.operator) continue
    const entry = grouped.get(well.operatorId) ?? {
      operatorId: well.operatorId,
      operator: cleanText(well.operator),
      count: 0,
      gas: 0,
    }
    entry.count += 1
    entry.gas += well.gasProd3Yr
    grouped.set(well.operatorId, entry)
  }
  return [...grouped.values()].sort((a, b) => b.gas - a.gas).slice(0, limit)
}

export function coverage(detail: BcerWellDetail): Array<{ label: string; ok: boolean }> {
  return [
    { label: 'Production', ok: detail.productionSeries.some((row) => row.gasVolumeKm3 !== null) },
    { label: 'Gas analysis', ok: detail.gasAnalysis.length > 0 },
    { label: 'Directional survey', ok: detail.directionalSurvey.length > 0 || detail.overview.totalMDepth !== null },
    { label: 'Completions', ok: detail.fracSummary.length > 0 || detail.fracDescriptions.length > 0 },
    { label: 'Casing', ok: detail.casings.length > 0 },
    { label: 'Pay zones', ok: detail.payZones.length > 0 },
    { label: 'Abandonment', ok: detail.abandonment.length > 0 },
    { label: 'Coordinates', ok: hasLocation(detail.overview) },
  ]
}

export function timeline(detail: BcerWellDetail): BcerRecord[] {
  const events: Array<{ date: number; event: string; detail: string | null }> = []
  const add = (date: number | string | null | undefined, event: string, text: string | null) => {
    const value = Number(date)
    if (date != null && date !== '' && Number.isFinite(value)) events.push({ date: value, event, detail: text })
  }
  // Months (YYYYMM) sort before days (YYYYMMDD) unless they share a scale.
  const asDay = (month: number | null) => (month == null ? null : month * 100 + 1)
  add(asDay(detail.overview.spudMon), 'Spud', cleanText(detail.overview.operator) || null)
  add(asDay(detail.overview.rigRelMon), 'Rig release', cleanText(detail.overview.areaDesc) || null)
  add(asDay(detail.overview.firstProdMon), 'First production', cleanText(detail.overview.formDesc) || null)
  for (const row of detail.fracDescriptions) add(row.compltn_date, 'Completion', textField(row, 'compltn_summry'))
  for (const row of detail.gasAnalysis)
    add(row.sampleDate, 'Gas sample', row.sampleOrder ? `Sample ${row.sampleOrder}` : null)
  for (const row of detail.casings) add(row.casing_date, 'Casing', textField(row, 'casing_type'))
  for (const row of detail.abandonment) add(row.abandonment_date, 'Abandonment', textField(row, 'remarks'))
  return events
    .sort((a, b) => a.date - b.date)
    .map((item) => ({ date: formatDateCode(item.date), event: item.event, detail: item.detail }))
}

// ---- Production explorer (fiscal-year gas summed over a filtered set) ----

export interface ExplorerFilters {
  area: string
  formation: string
  operator: string
  orientation: BcerOrientationFilter
}

export const EMPTY_EXPLORER_FILTERS: ExplorerFilters = { area: '', formation: '', operator: '', orientation: 'all' }

export function explorerWells(data: BcerProductionExplorer, filters: ExplorerFilters): BcerExplorerWell[] {
  return data.wells.filter(
    (well) =>
      (!filters.area || cleanText(well.areaDesc) === filters.area) &&
      (!filters.formation || cleanText(well.formDesc) === filters.formation) &&
      (!filters.operator || cleanText(well.operator) === filters.operator) &&
      (filters.orientation === 'all' || isHorizontal(well.orientation) === (filters.orientation === 'horizontal')),
  )
}

/** Fiscal-year gas (000 m³) summed over the wells, labelled "2011/12". */
export function explorerSeries(data: BcerProductionExplorer, wells: readonly BcerExplorerWell[]) {
  const sums = data.fiscalYears.map(() => 0)
  for (const well of wells) {
    well.production.forEach((value, index) => {
      if (value !== null && Number.isFinite(value) && index < sums.length) sums[index] += value
    })
  }
  return data.fiscalYears.map((year, index) => ({
    label: `${year - 1}/${String(year).slice(2)}`,
    value: sums[index],
  }))
}

interface DetailManifest {
  batches: Array<{ index: number; minWa: number; maxWa: number }>
}

/** A well's full record, from the batch of 50 that holds its WA number. */
export async function readWellDetail(
  waNum: number,
  read: <T>(path: string) => Promise<T>,
): Promise<BcerWellDetail | null> {
  const manifest = await read<DetailManifest>('wells/detail/manifest')
  const batch = manifest.batches.find((entry) => waNum >= entry.minWa && waNum <= entry.maxWa)
  if (!batch) return null
  const records = await read<Record<string, BcerWellDetail>>(`wells/detail/batch-${batch.index}`)
  return records[String(waNum)] ?? null
}
