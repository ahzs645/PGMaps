import {
  featureQueryUrl,
  normalizeWebMap,
  record,
  type FeatureLayerPlan,
} from '@/maps/project-story/editorial/adapters/arcgisWebMap'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import type { Reader } from '../maps/source'
import type { View } from '../offline/area'
import type { PaintedLayer } from './sources'

const approved =
  /^https:\/\/(?:services5\.arcgis\.com\/SBTXIEUGWbqzUecw\/arcgis|tiles\.arcgis\.com\/tiles\/SBTXIEUGWbqzUecw\/arcgis|gs-pub\.praha\.eu\/arcgis|gp\.iprpraha\.cz\/imgs)\/rest\/services\/[\w%./-]+\/(?:MapServer|FeatureServer|ImageServer)(?:\/\d+)?$/

export function fitsBuildingQuery([w, s, e, n]: View['bounds']) {
  return e > w && n > s && e - w <= 0.035 && n - s <= 0.03
}

// Bound feature reads to an explicit area. Never publish a partial page as a complete download.
async function features(r: Reader, plan: FeatureLayerPlan, view: View) {
  const features: GeoJSON.Feature[] = []
  if (!fitsBuildingQuery(view.bounds)) throw Error('Zoom in before loading building footprints.')
  const ids = new Set<string>()
  for (let page = 0; page < 6; page++) {
    if (r.signal.aborted) throw Error('Cancelled')
    const url = featureQueryUrl(
      plan,
      view.bounds,
      features.length,
      Math.max(0.000001, 360 / (512 * 2 ** view.camera.z)),
    )
    const data = await r.json<
      GeoJSON.FeatureCollection & { exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean } }
    >(url)
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features))
      throw Error('The feature service is unavailable.')
    for (const f of data.features) {
      const id = f.properties?.[plan.fields[0]] ?? f.id
      if (id == null || ids.has(String(id))) throw Error('Overlapping or incomplete ArcGIS pages.')
      ids.add(String(id))
      features.push(f)
    }
    if (!data.exceededTransferLimit && !data.properties?.exceededTransferLimit && data.features.length < 2000)
      return { type: 'FeatureCollection' as const, features }
    if (!data.features.length) break
  }
  throw Error('Too many features. Zoom in and load a smaller area.')
}

export async function webMapLayers(r: Reader, style: SceneLayer, view?: View) {
  const { data, webMap } = style.layer
  if (!/^\/data\/story-documents\/prague\/maps\/[a-f0-9]{32}\.json$/.test(data) || !webMap)
    throw Error('Unsupported web map.')
  const doc = await r.json<{ operationalLayers: Record<string, unknown>[] }>(data)
  const operationalLayers = doc.operationalLayers.filter(
    (l) => webMap.find((s) => s.id === l.id)?.visible ?? l.visibility !== false,
  )
  if (
    operationalLayers.some(
      (l) =>
        typeof l.url !== 'string' ||
        !approved.test(l.url) ||
        l.url.includes('..') ||
        ![
          'ArcGISFeatureLayer',
          'ArcGISMapServiceLayer',
          'ArcGISTiledMapServiceLayer',
          'ArcGISTiledImageServiceLayer',
          'ArcGISImageServiceLayer',
        ].includes(String(l.layerType)),
    )
  )
    throw Error('Unsupported ArcGIS service.')
  // Reuse the web reader's renderers and tile templates. Keep the PGMaps basemap.
  const web = await normalizeWebMap({ operationalLayers }, async (url) => {
    const m = await r.json<Record<string, unknown>>(url)
    if (m.error) throw Error('Service unavailable.')
    return m
  })
  const result: PaintedLayer[] = []
  for (const l of web.style.layers) {
    if (l.type !== 'fill' && l.type !== 'raster') continue
    const source = web.style.sources[l.source]
    const credit = String(record(source).attribution || 'IPR Prague')
    if (l.type === 'raster' && source.type === 'raster' && source.tiles) {
      result.push({
        style,
        credit,
        raster: {
          tiles: source.tiles,
          tileSize: source.tileSize,
          minzoom: source.minzoom,
          maxzoom: source.maxzoom,
          opacity: Number(l.paint?.['raster-opacity'] ?? 1),
        },
      })
    }
    if (l.type === 'fill' && view) {
      const p = web.features.find((p) => p.id === l.source)
      if (!p) continue
      const [idProperty, field] = p.fields
      const layer = { ...style.layer, idProperty, labelProperty: idProperty, selectionDetailProperty: field }
      const fillColor = l.paint?.['fill-color'] as string | unknown[]
      const painted = {
        ...style,
        layer,
        fillColor,
        fillOpacity: Number(l.paint?.['fill-opacity'] ?? 1),
        lineOpacity: 0,
      }
      result.push({ style: painted, source: await features(r, p, view), credit })
    }
  }
  if (!result.length) throw Error('This ArcGIS view is unavailable. Open the original story for more detail.')
  if (web.warnings.length) result[0].credit += ' · Some source layers are unavailable.'
  return result
}
