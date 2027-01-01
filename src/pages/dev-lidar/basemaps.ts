import type { BasemapChoice } from '@/components/ui/map-satellite-imagery'

/**
 * The LiDAR tools take the app's shared basemap choice (`BASEMAP_CHOICES`, `basemapStyles`):
 * `map` is the app's own map, light or dark with the theme, `satellite` lays Esri imagery under
 * its labels, `none` is a plain background. A theme or basemap change replaces the style, which
 * drops every layer a page added itself; `LidarMap` puts the anchors below back and calls the
 * page's `onStyleReady` to add its layers again.
 */
export type Basemap = BasemapChoice
export const SATELLITE_SERVICE = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'

export {
  IMAGERY_ANCHOR,
  RELIEF_ANCHOR,
  LABEL_ANCHOR,
  lidarAnchorLayers,
  installLidarAnchors,
  applyBasemapLabels,
} from '@/lib/lidar/mapAnchors'

export interface ImageryCitation {
  source: string
  date: string | null
  resolution: number | null
  minLevel: number
  maxLevel: number
}

export function imageryCitationUrl(longitude: number, latitude: number) {
  const params = new URLSearchParams({
    f: 'json',
    where: '1=1',
    geometry: `${longitude},${latitude}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'SRC_DATE,SRC_RES,NICE_DESC,NICE_NAME,MinMapLevel,MaxMapLevel',
    returnGeometry: 'false',
  })
  return `${SATELLITE_SERVICE}/4/query?${params}`
}

export function parseImageryCitations(data: unknown): ImageryCitation[] {
  const value = data as { error?: unknown; features?: { attributes: Record<string, unknown> }[] }
  if (value?.error || !Array.isArray(value?.features)) throw Error('Imagery metadata unavailable')
  return value.features.map(({ attributes: a }) => {
    const raw = String(a.SRC_DATE ?? '')
    const candidate = /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : null
    const date =
      candidate &&
      Number.isFinite(Date.parse(candidate)) &&
      new Date(candidate).toISOString().slice(0, 10) === candidate
        ? candidate
        : null
    return {
      source: String(a.NICE_DESC || a.NICE_NAME || 'Unknown source'),
      date,
      resolution: typeof a.SRC_RES === 'number' && a.SRC_RES > 0 ? a.SRC_RES : null,
      minLevel: typeof a.MinMapLevel === 'number' ? a.MinMapLevel : 0,
      maxLevel: typeof a.MaxMapLevel === 'number' ? a.MaxMapLevel : 24,
    }
  })
}
