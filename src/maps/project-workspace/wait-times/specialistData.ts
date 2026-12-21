import { formatNumber } from '@/lib/format'

export interface SpecialistProcedure {
  procedure_key: string
  procedure_name: string
  adult_flag: string | null
  cases_waiting_raw: string | null
  cases_waiting: number | null
  p50_weeks: number | null
  p90_weeks: number | null
}

export interface FacilitySpecialist {
  specialist_id: string
  specialist_name: string
  row_count: number
  case_total_known: number
  procedure_count: number
  procedures: SpecialistProcedure[]
}

export interface FacilityProcedureSummary {
  procedure_key: string
  name: string
  adult_flag: string | null
  row_count: number
  case_total_known: number
}

export interface SpecialistFacility {
  id: string
  facility_name: string
  source_facility_name: string
  health_authority: string
  address: string | null
  locality: string | null
  province: string | null
  postal_code: string | null
  latitude: number
  longitude: number
  verification_status: string | null
  source_label: string | null
  source_url: string | null
  notes: string | null
  is_rollup_child: boolean
  specialists: FacilitySpecialist[]
  procedures: FacilityProcedureSummary[]
  wait_time_row_count: number
  case_total_known: number
  specialist_count: number
  procedure_count: number
}

export interface SpecialistMapData {
  metadata: {
    latest_run_id: number
    facility_count: number
    mapped_source_facility_count: number
    rollup_child_count: number
    specialist_count: number
    procedure_count: number
  }
  facilities: SpecialistFacility[]
}

export interface FacilityWaitMetrics {
  knownCases: number
  suppressedCaseRows: number
  p50MedianWeeks: number | null
  p90MedianWeeks: number | null
  procedureRows: number
}

export type WaitBand = 'short' | 'medium' | 'long' | 'unknown'
export type PatientType = 'all' | 'adult' | 'pediatric'
export type SpecialistSort = 'wait' | 'cases' | 'specialists' | 'name'

export interface SpecialistFilter {
  procedureName?: string | null
  patientType?: PatientType
}

export interface ProcedureOption {
  name: string
  rowCount: number
  caseTotalKnown: number
  facilityCount: number
}

export const SPECIALIST_WAIT_DATA_URL = '/data/bc-wait-specialists.json'
export const SPECIALIST_WAIT_MAP_CENTER: [number, number] = [-124.4, 51.8]
export const SPECIALIST_WAIT_MAP_ZOOM = 4.7

export function formatCases(value: number | null | undefined): string {
  return formatNumber(value, { fallback: '--' })
}

export function formatWeeks(value: number | null | undefined): string {
  if (value == null) return '--'
  return `${value.toFixed(1)}w`
}

export function procedureMatchesFilter(procedure: SpecialistProcedure, filter: SpecialistFilter): boolean {
  if (filter.procedureName && procedure.procedure_name !== filter.procedureName) return false
  if (filter.patientType === 'adult' && procedure.adult_flag !== 'Y') return false
  if (filter.patientType === 'pediatric' && procedure.adult_flag !== 'N') return false
  return true
}

export function facilityMatchesFilter(facility: SpecialistFacility, filter: SpecialistFilter): boolean {
  if (!filter.procedureName && (!filter.patientType || filter.patientType === 'all')) return true
  return facility.specialists.some((specialist) =>
    specialist.procedures.some((procedure) => procedureMatchesFilter(procedure, filter)),
  )
}

export function facilityWaitMetrics(facility: SpecialistFacility, filter: SpecialistFilter = {}): FacilityWaitMetrics {
  const p50Values: number[] = []
  const p90Values: number[] = []
  let suppressedCaseRows = 0
  let procedureRows = 0
  let knownCases = 0

  facility.specialists.forEach((specialist) => {
    specialist.procedures.forEach((procedure) => {
      if (!procedureMatchesFilter(procedure, filter)) return
      procedureRows += 1
      if (procedure.p50_weeks != null) p50Values.push(procedure.p50_weeks)
      if (procedure.p90_weeks != null) p90Values.push(procedure.p90_weeks)
      if (procedure.cases_waiting != null) knownCases += procedure.cases_waiting
      else if (procedure.cases_waiting_raw?.toLowerCase().includes('less than')) suppressedCaseRows += 1
    })
  })

  return {
    knownCases,
    suppressedCaseRows,
    p50MedianWeeks: median(p50Values),
    p90MedianWeeks: median(p90Values),
    procedureRows,
  }
}

export function buildProcedureOptions(facilities: SpecialistFacility[]): ProcedureOption[] {
  const options = new Map<string, ProcedureOption>()
  facilities.forEach((facility) => {
    const countedNames = new Set<string>()
    facility.procedures.forEach((procedure) => {
      const existing = options.get(procedure.name) ?? {
        name: procedure.name,
        rowCount: 0,
        caseTotalKnown: 0,
        facilityCount: 0,
      }
      existing.rowCount += procedure.row_count
      existing.caseTotalKnown += procedure.case_total_known
      if (!countedNames.has(procedure.name)) {
        existing.facilityCount += 1
        countedNames.add(procedure.name)
      }
      options.set(procedure.name, existing)
    })
  })
  return Array.from(options.values()).sort((a, b) => b.rowCount - a.rowCount || a.name.localeCompare(b.name))
}

export function compareFacilities(sort: SpecialistSort, filter: SpecialistFilter) {
  return (a: SpecialistFacility, b: SpecialistFacility): number => {
    if (sort === 'name') return a.facility_name.localeCompare(b.facility_name)
    if (sort === 'specialists') return b.specialist_count - a.specialist_count
    const metricsA = facilityWaitMetrics(a, filter)
    const metricsB = facilityWaitMetrics(b, filter)
    if (sort === 'cases') return metricsB.knownCases - metricsA.knownCases
    // sort === 'wait': longest median P90 first, unknowns last
    const waitA = metricsA.p90MedianWeeks
    const waitB = metricsB.p90MedianWeeks
    if (waitA == null && waitB == null) return a.facility_name.localeCompare(b.facility_name)
    if (waitA == null) return 1
    if (waitB == null) return -1
    return waitB - waitA
  }
}

export function waitBand(p90Weeks: number | null | undefined): 'short' | 'medium' | 'long' | 'unknown' {
  if (p90Weeks == null) return 'unknown'
  if (p90Weeks < 12) return 'short'
  if (p90Weeks < 26) return 'medium'
  return 'long'
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[mid]
  return (sorted[mid - 1] + sorted[mid]) / 2
}

export function searchFacility(facility: SpecialistFacility, term: string): boolean {
  const normalized = term.trim().toLowerCase()
  if (!normalized) return true
  const matches = (value: string | null | undefined) => value?.toLowerCase().includes(normalized) ?? false
  return (
    [
      facility.facility_name,
      facility.source_facility_name,
      facility.health_authority,
      facility.locality,
      facility.address,
    ].some(matches) ||
    facility.specialists.some((specialist) => matches(specialist.specialist_name)) ||
    facility.procedures.some((procedure) => matches(procedure.name))
  )
}

export const BAND_COLORS: Record<WaitBand, string> = {
  short: '#0f766e',
  medium: '#b45309',
  long: '#991b1b',
  unknown: '#475569',
}

export const ROLLUP_COLOR = '#9a5b13'
export const BAND_OPTIONS: Array<{ value: 'all' | WaitBand; label: string; color: string }> = [
  { value: 'all', label: 'All', color: '#94a3b8' },
  { value: 'short', label: '< 12w', color: BAND_COLORS.short },
  { value: 'medium', label: '12-26w', color: BAND_COLORS.medium },
  { value: 'long', label: '26w+', color: BAND_COLORS.long },
  { value: 'unknown', label: 'No P90', color: BAND_COLORS.unknown },
]
