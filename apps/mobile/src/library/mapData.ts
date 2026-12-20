// Library items as the two GeoJSON collections the Field map draws (LibraryLayers.tsx). Pure.
import { geometryBounds, unionBounds, type Bounds } from '@/lib/library/geometry'
import { itemLabel, type LibraryContent, type LibraryKind } from '@/lib/library/model'

/** One colour a kind, when an item has none of its own. */
export const KIND_COLOURS: Record<LibraryKind, string> = {
  waypoint: '#d9480f',
  note: '#7048e8',
  route: '#1971c2',
  track: '#c2255c',
  area: '#2b8a3e',
}

export interface LibraryMapData {
  /** Points: waypoints and placed notes, clustered on the map. */
  points: GeoJSON.FeatureCollection
  /** Lines and areas. */
  shapes: GeoJSON.FeatureCollection
  bounds: Bounds | null
  /** What is shown, for the notice and the clear button. */
  title: string
}

export function libraryMapData(items: readonly LibraryContent[], title: string): LibraryMapData {
  const points: GeoJSON.Feature[] = []
  const shapes: GeoJSON.Feature[] = []
  for (const [index, item] of items.entries()) {
    if (!item.geometry) continue
    const feature: GeoJSON.Feature = {
      type: 'Feature',
      id: index,
      geometry: item.geometry as GeoJSON.Geometry,
      properties: { name: itemLabel(item), kind: item.kind, color: item.colour ?? KIND_COLOURS[item.kind] },
    }
    if (item.geometry.type === 'Point') points.push(feature)
    else shapes.push(feature)
  }
  return {
    points: { type: 'FeatureCollection', features: points },
    shapes: { type: 'FeatureCollection', features: shapes },
    bounds: unionBounds(items.map((item) => geometryBounds(item.geometry))),
    title,
  }
}
