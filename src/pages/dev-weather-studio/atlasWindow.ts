import type { Map as MapLibre, GeoJSONSource, MapSourceDataEvent } from 'maplibre-gl'
import { loadAtlasDetail, type AtlasDetail } from './atlasDetail'

export const REGIONAL_SOURCE = 'studio-atlas-detail'
const minimumZoom = 4.5
export type AtlasWindow = [west: number, south: number, east: number, north: number]

function viewport(map: MapLibre): AtlasWindow {
  const box = map.getBounds()
  const west = box.getWest()
  const east = box.getEast()
  return [west, box.getSouth(), east < west ? east + 360 : east, box.getNorth()]
}

/** Keep a margin around all four edges so small drags don't retile the
 * region. Let the longitude interval cross 180° in either direction. */
export function paddedWindow([w, s, e, n]: AtlasWindow): AtlasWindow {
  const dx = (e - w) * 0.6
  const dy = (n - s) * 0.6
  return [w - dx, s - dy, e + dx, n + dy]
}

export function coversView([w, s, e, n]: AtlasWindow, [left, bottom, right, top]: AtlasWindow) {
  const offset = 360 * Math.round((w + e - left - right) / 720)
  return (e - w >= 360 || (left + offset >= w && right + offset <= e)) && bottom >= s && top <= n
}

export function regionalFeatures(atlas: AtlasDetail, [w, s, e, n]: AtlasWindow): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const group of [atlas.land, atlas.lakes, atlas.rivers]) {
    for (const feature of group) {
      // The atlas splits at the date line. Test the first world copy
      // whose eastern edge is not west of this window.
      const [left, bottom, right, top] = feature.bbox!
      if (top < s || bottom > n || left + 360 * Math.ceil((w - right) / 360) > e) continue
      features.push(feature)
    }
  }
  return { type: 'FeatureCollection', features }
}

/** The worldwide overview stays resident. Swap only after the worker has
 * indexed this window. Toggle paint so user layer visibility is preserved. */
export function mountRegionalAtlas(map: MapLibre, signal: AbortSignal) {
  let area: AtlasWindow | undefined
  let shown = false
  let pending = false

  function reveal(detail: boolean) {
    if (detail === shown || signal.aborted) return
    shown = detail
    map.setPaintProperty('basemap-land', 'fill-opacity', detail ? 0 : 1)
    map.setPaintProperty('basemap-borders', 'line-opacity', detail ? 0 : 1)
    map.setPaintProperty('studio-land', 'fill-opacity', detail ? 1 : 0)
    map.setPaintProperty('studio-coast', 'line-opacity', detail ? 1 : 0)
    map.setPaintProperty('studio-lakes', 'fill-opacity', detail ? 1 : 0)
    map.setPaintProperty('studio-waterways', 'line-opacity', detail ? 0.62 : 0)
  }

  function leaveWindow() {
    if (shown && area && (map.getZoom() < minimumZoom || !coversView(area, viewport(map)))) reveal(false)
  }
  function refresh() {
    if (signal.aborted || pending || map.getZoom() < minimumZoom) return
    if (area && coversView(area, viewport(map))) return reveal(true)
    pending = true
    void loadAtlasDetail(signal)
      .then((atlas) => {
        if (signal.aborted) return
        if (map.getZoom() < minimumZoom) {
          pending = false
          return
        }
        area = paddedWindow(viewport(map))
        map.getSource<GeoJSONSource>(REGIONAL_SOURCE)?.setData(regionalFeatures(atlas, area))
      })
      .catch(() => {
        // Keep the coarser atlas and allow another try on the next move.
        area = undefined
        pending = false
        reveal(false)
      })
  }
  function ready(event: MapSourceDataEvent) {
    if (!pending || !area || event.sourceId !== REGIONAL_SOURCE || !event.isSourceLoaded) return
    pending = false
    refresh()
  }
  map.on('move', leaveWindow)
  map.on('moveend', refresh)
  map.on('sourcedata', ready)
  signal.addEventListener(
    'abort',
    () => {
      map.off('move', leaveWindow)
      map.off('moveend', refresh)
      map.off('sourcedata', ready)
    },
    { once: true },
  )
  refresh()
}
