import type { Place } from '@/lib/mapApps/places'
import type { Frame } from './sources'
import { observationArchive } from '@/lib/mapApps/observationTiles'

export type StoredMap = { chapter: number; title: string; frame: Frame; omitted: number }

function collection(value?: GeoJSON.FeatureCollection) {
  return value?.type === 'FeatureCollection' && Array.isArray(value.features)
}
// Only app-owned snapshots include a local vector file. Other remote sources
// stay out of saved maps. Never use a network URL from saved records.
export function archivable(l: Frame['layers'][number]) {
  const layer = l?.style?.layer
  return (
    !!layer &&
    !l.raster &&
    layer.format !== 'pmtiles' &&
    !layer.data?.startsWith('https://maps.gov.bc.ca/') &&
    (l.tiles
      ? !l.source &&
        !!observationArchive(layer) &&
        l.tiles.sourceLayer === 'observations' &&
        Number.isSafeInteger(l.tiles.bytes) &&
        l.tiles.bytes > 0
      : collection(l.source))
  )
}
export function validMap(map: StoredMap) {
  return (
    !!map &&
    Number.isInteger(map.chapter) &&
    map.chapter >= 0 &&
    typeof map.title === 'string' &&
    !!map.frame &&
    collection(map.frame.pins) &&
    (map.frame.sceneLegend === undefined ||
      (Array.isArray(map.frame.sceneLegend) &&
        map.frame.sceneLegend.every((e) => typeof e?.label === 'string' && typeof e?.color === 'string'))) &&
    Array.isArray(map.frame.layers) &&
    map.frame.layers.every(archivable) &&
    (map.frame.layers.length > 0 || map.frame.pins.features.length > 0)
  )
}
export function archiveMap(chapter: number, title: string, frame: Frame): StoredMap | undefined {
  const layers = frame.layers
    .filter(archivable)
    .map(({ facets: _facets, controls: _controls, search: _search, records: _records, ...layer }) =>
      layer.tiles ? { ...layer, tiles: { ...layer.tiles, pmtilesUrl: '' } } : layer,
    )
  const map = {
    chapter,
    title,
    frame: {
      layers,
      pins: frame.pins,
      explorer: frame.explorer,
      display: frame.display,
      sceneLegend: layers.length === frame.layers.length ? frame.sceneLegend : undefined,
    },
    omitted: frame.layers.length - layers.length,
  }
  if (validMap(map)) return map
}
export function storedMap(place?: Place) {
  const map = (place as (Place & { savedMap?: StoredMap }) | undefined)?.savedMap
  return map && validMap(map) && map.chapter < (place?.facts?.chapters?.length ?? 0) ? map : undefined
}

// One companion file per vector layer, named by its slot within the saved
// frame. Rebind its URI on open since iOS can move the app sandbox.
export function observationFiles(place?: Place) {
  return (
    storedMap(place)?.frame.layers.flatMap(({ style, tiles }, index) =>
      tiles ? [{ name: 'observations-' + index + '.pmtiles', layer: style.layer, tiles }] : [],
    ) ?? []
  )
}
