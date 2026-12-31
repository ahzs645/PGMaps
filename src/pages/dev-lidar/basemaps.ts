import type { LayerSpecification, Map } from 'maplibre-gl'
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

/** Imagery goes under this, relief under the next, and the LiDAR layers under the labels anchor. */
export const IMAGERY_ANCHOR = 'lidar-imagery-anchor'
export const RELIEF_ANCHOR = 'lidar-relief-anchor'
export const LABEL_ANCHOR = 'basemap-label-anchor'
const ANCHORS = [IMAGERY_ANCHOR, RELIEF_ANCHOR, LABEL_ANCHOR]

/** The anchor layers, bottom to top: invisible backgrounds that only mark places in the stack. */
export function lidarAnchorLayers(): LayerSpecification[] {
  return ANCHORS.map((id) => ({ id, type: 'background', paint: { 'background-opacity': 0 } }))
}

/** The basemap's own layers: everything drawn from one of its vector sources. */
function basemapLayers(map: Pick<Map, 'getStyle'>) {
  const style = map.getStyle()
  const vector = new Set(
    Object.entries(style?.sources ?? {})
      .filter(([, source]) => source.type === 'vector')
      .map(([id]) => id),
  )
  return (style?.layers ?? []).filter((layer) => 'source' in layer && vector.has(layer.source as string))
}

/**
 * Keep survey cells above every basemap fill and below the labels. CARTO places
 * a waterway label before its roads and building fills. Group any such early
 * labels with the final labels in their original order when the style loads.
 */
export function installLidarAnchors(map: Pick<Map, 'getStyle' | 'getLayer' | 'addLayer' | 'moveLayer'>) {
  const base = basemapLayers(map)
  const firstLabel = base.find((layer) => layer.type === 'symbol')?.id
  if (firstLabel && !map.getLayer(LABEL_ANCHOR)) {
    const lastGeometry = base.findLastIndex((layer) => layer.type !== 'symbol')
    const before = base[lastGeometry + 1]?.id
    for (const layer of base.slice(0, lastGeometry + 1)) if (layer.type === 'symbol') map.moveLayer(layer.id, before)
  }
  for (const layer of lidarAnchorLayers()) if (!map.getLayer(layer.id)) map.addLayer(layer, firstLabel)
}

/** The labels this module hid, per map, so showing them again leaves the style's own hidden ones hidden. */
const hiddenLabels = new WeakMap<object, Set<string>>()

/**
 * Shows or hides the basemap's labels. `freshStyle` after a style load: the new style's layers
 * carry their own visibility, so nothing hidden on the old one is remembered.
 */
export function applyBasemapLabels(
  map: Pick<Map, 'getStyle' | 'getLayer' | 'setLayoutProperty'>,
  labels: boolean,
  freshStyle = false,
) {
  let hidden = hiddenLabels.get(map)
  if (!hidden || freshStyle) hiddenLabels.set(map, (hidden = new Set()))
  if (labels) {
    for (const id of hidden) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
    hidden.clear()
    return
  }
  for (const layer of basemapLayers(map))
    if (layer.type === 'symbol' && layer.layout?.visibility !== 'none') {
      map.setLayoutProperty(layer.id, 'visibility', 'none')
      hidden.add(layer.id)
    }
}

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
