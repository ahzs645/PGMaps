import { GUIDE, byId } from '../../maps/pgdata/transit/network'

export type StopCategory = 'shelter' | 'accessible' | 'other'

export function stopCategory(stop: { hasShelter: boolean; accessible: boolean }): StopCategory {
  if (stop.hasShelter) return 'shelter'
  if (stop.accessible) return 'accessible'
  return 'other'
}

const ROUTE_ORDER = GUIDE.map(({ id }) => id)
export const DISPLAYED_ROUTES = new Set(ROUTE_ORDER)

export function routeSortValue(routeShortName: string): number {
  const index = ROUTE_ORDER.indexOf(routeShortName)
  if (index >= 0) return index
  const numeric = Number(routeShortName)
  return Number.isFinite(numeric) ? 1000 + numeric : 9999
}

export function routeColor(routeShortName: string, fallback: string): string {
  return byId.get(routeShortName)?.color ?? fallback
}

export const transitStops = {
  shelter: { color: '#0891b2', label: 'Shelter / exchange' },
  accessible: { color: '#0d9488', label: 'Accessible / sidewalk proxy' },
  other: { color: '#64748b', label: 'Other stop' },
} satisfies Record<StopCategory, { color: string; label: string }>
