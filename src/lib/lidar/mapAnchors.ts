import type { LayerSpecification, Map } from 'maplibre-gl'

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
