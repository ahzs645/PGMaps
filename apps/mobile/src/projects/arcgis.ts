import {
  createViewWindowScheduler,
  isUsableView,
  overscanBounds,
  windowHoldsView,
} from '@pgmaps/geo-toolkit/map/view-window'
import { FeatureViewportCache } from '@/maps/project-story/editorial/adapters/featureViewportCache'
import { planTiles } from '@/maps/project-story/editorial/adapters/praguePlans'
import { readFeaturePages, featureResolution } from '@/maps/project-story/editorial/adapters/featurePageReader'
import {
  featurePopupPlans,
  featurePopupUrl,
  popupContent,
  type FeaturePopupPlan,
} from '@/maps/project-story/editorial/adapters/featurePopup'
import {
  featureQueryUrl,
  normalizeWebMap,
  record,
  type NativeWebMap,
  type FeatureLayerPlan,
} from '@/maps/project-story/editorial/adapters/arcgisWebMap'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import type { Reader } from '../maps/source'
import type { View } from '../offline/area'
import type { PaintedLayer } from './sources'

const approved =
  /^https:\/\/(?:services5\.arcgis\.com\/SBTXIEUGWbqzUecw\/arcgis|tiles\.arcgis\.com\/tiles\/SBTXIEUGWbqzUecw\/arcgis|gs-pub\.praha\.eu\/arcgis|gp\.iprpraha\.cz\/imgs)\/rest\/services\/[\w%./-]+\/(?:MapServer|FeatureServer|ImageServer)(?:\/\d+)?$/

const maxPages = 6
const overscan = 1.35
const maxPlans = 6
export function fitsBuildingQuery(bounds: View['bounds']) {
  if (!isUsableView(bounds)) return false
  const [w, s, e, n] = bounds
  return e - w <= 0.035 && n - s <= 0.03
}

/** Start at the story viewpoint. Only tighten the scale if a full-screen
 * footprint request would exceed the same bounds used when panning. */
export function comparisonViewport(camera: View['camera'], width: number, height: number): View {
  const { lng, lat } = camera
  const y = Math.asinh(Math.tan((lat * Math.PI) / 180))
  for (let z = camera.z; z <= 22; z += 0.5) {
    const halfPixel = featureResolution(z)
    const dx = width * halfPixel
    const dy = (height * halfPixel * Math.PI) / 180
    const bounds: View['bounds'] = [
      lng - dx,
      (Math.atan(Math.sinh(y - dy)) * 180) / Math.PI,
      lng + dx,
      (Math.atan(Math.sinh(y + dy)) * 180) / Math.PI,
    ]
    if (fitsBuildingQuery(bounds)) return { camera: { ...camera, z }, bounds }
  }
  throw Error('Invalid comparison viewport.')
}

function buffered(bounds: View['bounds']) {
  const extra = overscanBounds(bounds, overscan)
  return fitsBuildingQuery(extra) && windowHoldsView(extra, bounds) ? extra : bounds
}

/** Let a chapter and both sides of a comparison follow the same gesture rule.
 * Keep the throttle separate from the query margin so a nearly full window
 * can still be served without exceeding the public service's bounds. */
export function followBuildings(onArea: (view: View) => void) {
  let latest: View | undefined
  let sent: View | undefined
  const scheduler = createViewWindowScheduler({
    rule: { overscan: 1, throttleMs: 500, settleMs: 150 },
    minZoom: 0,
    level: (_, z) => Math.ceil(z),
    onChange({ window, paused }) {
      if (!latest || (paused && fitsBuildingQuery(latest.bounds))) return
      if (paused) {
        if (!sent || fitsBuildingQuery(sent.bounds)) onArea(latest)
        sent = latest
        return
      }
      if (
        !window ||
        !fitsBuildingQuery(latest.bounds) ||
        !windowHoldsView(window.view, latest.bounds) ||
        window.level !== Math.ceil(latest.camera.z)
      )
        return
      if (sent && fitsBuildingQuery(sent.bounds) && Math.ceil(sent.camera.z) === window.level) {
        const area = buffered(sent.bounds)
        if (windowHoldsView(area, latest.bounds, area === sent.bounds ? 0 : 0.03)) return
      }
      sent = latest
      onArea(latest)
    },
  })
  return {
    update(view: View, moving: boolean) {
      if (!Number.isFinite(view.camera.z) || !isUsableView(view.bounds)) return
      latest = view
      const zoom = fitsBuildingQuery(view.bounds) ? view.camera.z : -1
      if (moving) scheduler.move(view.bounds, zoom)
      else scheduler.settle(view.bounds, zoom)
    },
    dispose: scheduler.dispose,
  }
}

// Maps can be saved offline. Keep live popup URLs out of those snapshots.
const popups = new WeakMap<GeoJSON.FeatureCollection, FeaturePopupPlan>()
export function originalPopup(r: Reader, source: GeoJSON.FeatureCollection, properties: Record<string, unknown>) {
  const plan = popups.get(source)
  if (!plan) return
  const url = featurePopupUrl(plan, properties[plan.objectIdField])
  if (!url) return
  return r.json<{ features?: { attributes?: Record<string, unknown> }[] }>(url).then((data) => {
    const attributes = data.features?.[0]?.attributes
    if (!attributes || r.signal.aborted) throw Error('Feature unavailable.')
    return popupContent(plan, attributes)
  })
}

/** One cache per open guide or comparison. Never share an in-flight request
 * with a newer gesture, or cache the partial pages of a cancelled load. */
export class ArcgisCache {
  private plans = new Map<string, NativeWebMap>()
  private areas = new FeatureViewportCache(24000, 250000, 4)
  retryMissing() {
    for (const [key, plan] of this.plans) if (plan.warnings.length) this.plans.delete(key)
  }
  async definition(r: Reader, style: SceneLayer) {
    const key = JSON.stringify([style.layer.data, style.layer.webMap])
    const cached = this.plans.get(key)
    if (cached) return cached
    const web = await definition(r, style)
    if (r.signal.aborted) throw Error('Cancelled')
    if (this.plans.size >= maxPlans) this.plans.delete(this.plans.keys().next().value!)
    this.plans.set(key, web)
    return web
  }
  async features(r: Reader, plan: FeatureLayerPlan, view: View) {
    if (!fitsBuildingQuery(view.bounds) || !Number.isFinite(view.camera.z))
      throw Error('Zoom in before loading building footprints.')
    const bounds = buffered(view.bounds)
    const resolution = featureResolution(Math.ceil(view.camera.z))
    let features = this.areas.get(plan, bounds, resolution)
    if (!features) {
      features = await readFeaturePages({
        signal: r.signal,
        idField: plan.fields[0],
        maxPages,
        request: (offset) => r.json(featureQueryUrl(plan, bounds, offset, resolution)),
      })
      if (r.signal.aborted) throw Error('Cancelled')
      this.areas.put(plan, bounds, resolution, features)
    }
    return { type: 'FeatureCollection' as const, features }
  }
}

async function definition(r: Reader, style: SceneLayer) {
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
    if (r.signal.aborted) throw Error('Cancelled')
    const m = await r.json<Record<string, unknown>>(url)
    if (m.error) throw Error('Service unavailable.')
    return m
  })
  // Historical maps have separate image and polygon services. Preserve
  // usable overlays when the source archive can't supply the original image.
  if (web.features.length !== operationalLayers.filter((layer) => layer.layerType === 'ArcGISFeatureLayer').length)
    throw Error('A Prague building service is unavailable.')
  return web
}

export async function webMapLayers(r: Reader, style: SceneLayer, view?: View, cache = new ArcgisCache()) {
  if (r.signal.aborted) throw Error('Cancelled')
  const web = await cache.definition(r, style)
  const plans = featurePopupPlans(web)
  const result: PaintedLayer[] = []
  if (view)
    for (const plan of web.plans ?? []) {
      if (plan.opacity <= 0) continue
      const images = planTiles(plan, buffered(view.bounds), view.camera.z)
      if (!images.length) continue
      result.push({
        style,
        credit: plan.credit,
        legend: [],
        raster: {
          tiles: images.map((image) => image.url),
          plan: { images, catalogue: plan.catalogue },
          minzoom: plan.minzoom,
          maxzoom: plan.maxzoom,
          opacity: plan.opacity,
        },
      })
    }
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
      const source = await cache.features(r, p, view)
      const popup = plans.find((item) => item.id === p.id)
      if (popup) popups.set(source, popup)
      result.push({ style: painted, source, credit, legend: p.legend })
    }
  }
  if (!result.length) throw Error('This ArcGIS view is unavailable. Open the original story for more detail.')
  if (web.warnings.length) result[0].missingRaster = true
  if (r.signal.aborted) throw Error('Cancelled')
  return result
}
