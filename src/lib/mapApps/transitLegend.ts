export type StopCategory = 'shelter' | 'accessible' | 'other'

export function stopCategory(stop: { hasShelter: boolean; accessible: boolean }): StopCategory {
  if (stop.hasShelter) return 'shelter'
  if (stop.accessible) return 'accessible'
  return 'other'
}

const ROUTE_PALETTE: Record<string, string> = {
  '1': '#005A9C',
  '5': '#F7931D',
  '10': '#7AC143',
  '11': '#F48BB8',
  '12': '#4B1A78',
  '15': '#EC008C',
  '16': '#22B8B0',
  '19': '#B77BB4',
  '46': '#8A1238',
  '47': '#00A64F',
  '55': '#13A8D8',
  '88': '#FFC20E',
  '89': '#0073AE',
  '91': '#A13A9D',
  '96': '#A7C539',
  '97': '#4F7F2A',
  '161': '#00843D',
}

const ROUTE_ORDER = [
  '1',
  '11',
  '10',
  '5',
  '55',
  '12',
  '15',
  '16',
  '19',
  '46',
  '47',
  '88',
  '89',
  '91',
  '96',
  '97',
  '161',
]
export const DISPLAYED_ROUTES = new Set(ROUTE_ORDER)

export function routeSortValue(routeShortName: string): number {
  const index = ROUTE_ORDER.indexOf(routeShortName)
  if (index >= 0) return index
  const numeric = Number(routeShortName)
  return Number.isFinite(numeric) ? 1000 + numeric : 9999
}

export function routeColor(routeShortName: string, fallback: string): string {
  return ROUTE_PALETTE[routeShortName] ?? fallback
}

export const transitStops = {
  shelter: { color: '#0891b2', label: 'Shelter / exchange' },
  accessible: { color: '#0d9488', label: 'Accessible / sidewalk proxy' },
  other: { color: '#64748b', label: 'Other stop' },
} satisfies Record<StopCategory, { color: string; label: string }>
