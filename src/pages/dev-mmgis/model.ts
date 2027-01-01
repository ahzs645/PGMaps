import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'
import area from '@turf/area'
import type { LoadedLayer } from '../dev-data/layerData'
import type { DataLayer, WorkspaceAction } from '../dev-data/model'
import { workspaceReducer } from '../dev-data/model'
import { layerFromUpload } from '../dev-data/layerFactory'
import { haversineMeters } from '../dev-forestry/visibility'
import { identifyFeatures } from './featureIdentity'
import { editVertex, geometryHandles } from './geometryEditing'

export type Coordinate = [number, number]
export type Tool = 'inspect' | 'point' | 'line' | 'polygon' | 'measure' | 'viewshed'
export type Panel = 'earth' | 'layers' | 'search' | 'draw' | 'terrain' | 'raster' | 'workspace'
export interface MissionLayer extends DataLayer {
  data: FeatureCollection
  timeProperty: string
  editable: boolean
  hiddenFeatures?: string[]
}
export const MAX_TILE_OVERLAYS = 20

export interface TileOverlay {
  id: string
  name: string
  tiles: string[]
  visible: boolean
  opacity: number
  attribution: string
  /** The deepest zoom the service has tiles for; the map stretches beyond. Absent: the map's own limit. */
  maxZoom?: number
  /** A COG and TiTiler base used for raw-value queries, not inferred tile colors. */
  cog?: { url: string; service: string; band: number }
}
export interface Camera {
  center: Coordinate
  zoom: number
  bearing: number
  pitch: number
}
export interface Bookmark {
  id: string
  name: string
  camera: Camera
  layers?: Array<Pick<MissionLayer, 'id' | 'visible' | 'opacity' | 'style' | 'filter'>>
  tiles?: Array<Pick<TileOverlay, 'id' | 'visible' | 'opacity'>>
  time?: Mission['time']
  view?: Mission['view']
  hillshade?: boolean
  terrain?: boolean
}
export interface Mission {
  schema: 'pgmaps-mission-v1'
  id: string
  name: string
  description: string
  layers: MissionLayer[]
  tiles: TileOverlay[]
  bookmarks: Bookmark[]
  camera: Camera
  view: 'map' | 'split' | 'globe'
  hillshade?: boolean
  terrain: boolean
  time: { enabled: boolean; start: string; end: string }
}
export const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
export const uid = () => crypto.randomUUID()
export const coordinate = (p: Position): Coordinate => [p[0], p[1]]
/** Names and labels; attribute names that layers refer to may be longer. */
export const MAX_TEXT = 200
export const MAX_KEY_TEXT = 4096
/** Shorten text to a stored limit without splitting a UTF-16 surrogate pair. */
export function clampText(value: string, max = MAX_TEXT): string {
  if (value.length <= max) return value
  const cut = value.slice(0, max),
    last = cut.charCodeAt(max - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}
/** “<name> copy”, keeping the suffix within the label limit. */
export const copyLabel = (name: string) => `${clampText(name, MAX_TEXT - 5)} copy`
/** File names, URL paths and typed names can exceed what a saved mission accepts; shorten them here. */
export function makeLayer(name: string, data: FeatureCollection, group = 'Your layers'): MissionLayer {
  data = identifyFeatures(data)
  name = clampText(name)
  return {
    ...layerFromUpload(uid(), name, { name, collection: data, skipped: 0 }),
    group: clampText(group),
    data,
    timeProperty: '',
    editable: false,
  }
}
export function updateLayers(mission: Mission, action: WorkspaceAction): Mission {
  return {
    ...mission,
    layers: workspaceReducer({ layers: mission.layers, groups: [] }, action).layers as MissionLayer[],
  }
}
export function moveLayer(mission: Mission, id: string, offset: number): Mission {
  const layers = [...mission.layers],
    index = layers.findIndex((l) => l.id === id)
  const target = index + offset
  if (index < 0 || target < 0 || target >= layers.length) return mission
  ;[layers[index], layers[target]] = [layers[target], layers[index]]
  return { ...mission, layers }
}
export function featureTime(feature: Feature, property: string): number | null {
  const value = feature.properties?.[property]
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const utc =
    typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && !/(Z|[+-]\d\d:?\d\d)$/i.test(value)
      ? `${value}Z`
      : value
  const time = typeof utc === 'number' ? utc : Date.parse(utc)
  return Number.isFinite(time) ? time : null
}
export function inTime(feature: Feature, property: string, time: Mission['time']): boolean {
  if (!time.enabled || !property) return true
  const value = featureTime(feature, property)
  return value !== null && value >= Date.parse(time.start) && value <= Date.parse(time.end) + 86_399_999
}
export function matchesSearch(feature: Feature, query: string): boolean {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const text = Object.entries(feature.properties ?? {})
    .filter(([k]) => !k.startsWith('__'))
    .map(([, v]) => (typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')))
    .join(' ')
    .toLocaleLowerCase()
  return terms.every((term) => text.includes(term))
}
/** Apply exactly the mission's visibility and time rules in both workbench and batch exports. */
export function filterMissionLayer(
  layer: MissionLayer,
  time: Mission['time'],
  data: LoadedLayer,
  search?: string,
): LoadedLayer {
  const hidden = new Set(layer.hiddenFeatures)
  return {
    ...data,
    collection: {
      ...data.collection,
      features: data.collection.features.filter(
        (f) =>
          !hidden.has(String(f.id)) && inTime(f, layer.timeProperty, time) && (!search || matchesSearch(f, search)),
      ),
    },
  }
}

/** Expand collection geometry for rendering while retaining the original feature identity. */
export function renderableCollection<P>(collection: FeatureCollection<Geometry, P>): FeatureCollection<Geometry, P> {
  const leaves = (geometry: Geometry): Geometry[] =>
    geometry.type === 'GeometryCollection' ? geometry.geometries.flatMap(leaves) : [geometry]
  return {
    ...collection,
    features: collection.features.flatMap((feature) =>
      leaves(feature.geometry).map((geometry) => ({ ...feature, geometry })),
    ),
  }
}
export function drawingGeometry(tool: Tool, points: Coordinate[], closed = true): Geometry | null {
  if (tool === 'point') return points.length ? { type: 'Point', coordinates: points[0] } : null
  if (points.length < (tool === 'polygon' && closed ? 3 : 2)) return null
  if (tool === 'polygon' && closed) return { type: 'Polygon', coordinates: [[...points, points[0]]] }
  return { type: 'LineString', coordinates: points }
}
export function measurement(points: Coordinate[], isArea: boolean) {
  let length = 0
  for (let i = 1; i < points.length; i++)
    length += haversineMeters(
      { lng: points[i - 1][0], lat: points[i - 1][1] },
      { lng: points[i][0], lat: points[i][1] },
    )
  return {
    length,
    area:
      isArea && points.length >= 3
        ? area({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] },
          })
        : null,
  }
}
export function geometryVertices(geometry: Geometry | null): Coordinate[] {
  return geometry ? geometryHandles(geometry).vertices.map((v) => v.point) : []
}
/** Preserve interior rings and untouched ordinates when moving a vertex. */
export function moveVertex(geometry: Geometry, index: number, point: Coordinate): Geometry {
  const vertex = geometryHandles(geometry).vertices[index]
  return vertex ? editVertex(geometry, vertex.address, point) : geometry
}
