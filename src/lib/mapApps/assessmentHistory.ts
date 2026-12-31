/** BC Assessment publishes consecutive years in the parcel's hist field. */
export const ASSESSMENT_HISTORY_START_YEAR = 2017
export function assessmentHistory(input: unknown): number[] | undefined {
  return Array.isArray(input) && input.length > 0 && input.every(Number.isFinite) ? input : undefined
}
export function assessmentYears(length: number) {
  return Array.from({ length }, (_, i) => ASSESSMENT_HISTORY_START_YEAR + i)
}

export function assessmentAt(history: readonly number[] | null | undefined, year: number) {
  const value = history?.[year - ASSESSMENT_HISTORY_START_YEAR]
  return Number.isFinite(value) ? value : undefined
}

/** Missing reports never add a zero or enter the denominator. */
export function assessmentAverages<T>(rows: readonly T[], history: (row: T) => readonly number[] | null | undefined) {
  const totals: number[] = []
  const counts: number[] = []
  for (const row of rows) {
    const values = history(row)
    if (!values) continue
    for (let i = 0; i < values.length; i++) {
      if (!Number.isFinite(values[i])) continue
      totals[i] = (totals[i] ?? 0) + values[i]
      counts[i] = (counts[i] ?? 0) + 1
    }
  }
  return assessmentYears(totals.length).map((year, i) => ({
    year,
    count: counts[i] ?? 0,
    average: counts[i] ? Math.round(totals[i] / counts[i]) : null,
  }))
}
