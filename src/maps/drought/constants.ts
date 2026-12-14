export const DROUGHT_LEVELS = [
  { level: 0, label: 'Normal or wetter than normal', color: '#e7f0bd' },
  { level: 1, label: 'Abnormally dry', color: '#f5f000' },
  { level: 2, label: 'Level 2', color: '#ffd17a' },
  { level: 3, label: 'Level 3', color: '#e4aa28' },
  { level: 4, label: 'Level 4', color: '#ed1c24' },
  { level: 5, label: 'Level 5', color: '#7b0d0d' },
]

export const DEFAULT_YEAR = 2025
export const droughtPaint = {
  fillOpacity: 0.82,
  lineWidth: 0.7,
  lineOpacity: 0.48,
  lineColor: '#263238',
  noLevelLine: '#4b5563',
  noLevelColor: '#8a8f98',
  noReportColor: 'rgba(0, 0, 0, 0)',
} as const

export const droughtMissing = {
  noLevel: { label: 'Not updated / no numeric level', color: droughtPaint.noLevelColor },
  noReport: { label: 'No report', color: droughtPaint.noReportColor },
}

/** Select the most severe report in a period. The detailed reader also needs
 * the latest end date when several reports have the same level. */
export function selectBasinReport<T>(
  records: readonly T[],
  level: (record: T) => number | null,
  end?: (record: T) => number,
) {
  let best: T | undefined
  for (const record of records) {
    const value = level(record) ?? -1
    const peak = best === undefined ? -1 : (level(best) ?? -1)
    if (best === undefined || value > peak || (value === peak && end && end(record) > end(best))) best = record
  }
  return best
}

export const DROUGHT_BC_CENTER: [number, number] = [-126.2, 54.5]
