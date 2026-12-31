import { haversineKm } from '@/lib/geo'
import type { ProjectPortalMapDef } from '../projectTypes'

export interface ProjectGlobeMap {
  airports: { code: string; city: string; location: [number, number] }[]
}

export function normalizeGlobeMap(value: unknown): ProjectGlobeMap | undefined {
  const rows = (value as { airports?: unknown } | null)?.airports
  if (!Array.isArray(rows) || rows.length < 2) return
  const airports: ProjectGlobeMap['airports'] = []
  const codes = new Set<string>()
  for (const item of rows) {
    const { code, city, location } = item ?? {}
    // Codes double as COBE CSS anchor identifiers. Coordinates use latitude first.
    if (
      typeof code !== 'string' ||
      !/^[A-Z]{3}$/.test(code) ||
      codes.has(code) ||
      typeof city !== 'string' ||
      !city.trim() ||
      !Array.isArray(location) ||
      location.length !== 2
    )
      return
    const [lat, lon] = location
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return
    codes.add(code)
    airports.push({ code, city, location: [lat, lon] })
  }
  return { airports }
}

export function flightDestinations(airports: ProjectGlobeMap['airports'], hub: ProjectGlobeMap['airports'][number]) {
  return airports
    .filter((a) => a.code !== hub.code)
    .map((a) => ({ ...a, distance: haversineKm(...hub.location, ...a.location) }))
    .sort((a, b) => a.distance - b.distance)
}

export function buildPortalWmsTileUrl(portal: ProjectPortalMapDef, layerName: string, mapPath?: string) {
  return [
    `${portal.endpoint}?MAP=${encodeURIComponent(mapPath ?? portal.defaultMapPath)}`,
    'SERVICE=WMS',
    'VERSION=1.1.1',
    'REQUEST=GetMap',
    `LAYERS=${encodeURIComponent(layerName)}`,
    'STYLES=',
    'FORMAT=image/png',
    'TRANSPARENT=TRUE',
    'SRS=EPSG:3857',
    'WIDTH=256',
    'HEIGHT=256',
    'BBOX={bbox-epsg-3857}',
  ].join('&')
}
