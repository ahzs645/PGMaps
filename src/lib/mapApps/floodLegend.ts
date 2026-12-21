export function getReturnPeriodScore(value: string): number {
  const normalized = value.replace(/^=/, '').trim().toLowerCase()
  if (!normalized || normalized.includes('n/a') || normalized.includes('no data') || normalized.includes('no rtp'))
    return -1
  if (normalized.includes('<1')) return 0
  const rangeMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*y?/)
  if (rangeMatch) return Number(rangeMatch[1])
  const singleMatch = normalized.match(/(\d+(?:\.\d+)?)\s*y/)
  return singleMatch ? Number(singleMatch[1]) : 0
}

export const FLOOD_POINT_BUCKETS = [
  { id: 'normal', label: '< 2 year / normal', color: '#38bdf8', test: (score: number) => score >= 0 && score < 2 },
  { id: 'twoyear', label: '2-5 year', color: '#facc15', test: (score: number) => score >= 2 && score < 5 },
  { id: 'fiveyear', label: '5-10 year', color: '#f97316', test: (score: number) => score >= 5 && score < 10 },
  { id: 'tenyear', label: '>= 10 year', color: '#dc2626', test: (score: number) => score >= 10 },
  { id: 'nodata', label: 'No data', color: '#94a3b8', test: (score: number) => score < 0 },
]

export const snowBasinKey = {
  title: 'Snow basins',
  entries: [{ label: 'RFC snow-basin polygons', color: '#60a5fa', symbol: 'area' }],
} as const
