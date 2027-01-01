/**
 * Library items on a map (docs/library-and-sharing.md): routes, tracks and areas in one GeoJSON
 * source, waypoints and notes in a clustered one. Both sources stay mounted while the items change
 * (`setData`), so showing another list never removes a layer or blanks the map. Opt-in: a page
 * renders it inside its `Map` with the items it wants shown.
 */
import { clusterRadius } from '@/lib/mapApps/clusters'
import { useMemo } from 'react'
import { MapGeoJsonLayer } from '@/components/ui/map-layers'
import { MapClusterLayer } from '@/components/ui/map-routes'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { itemStats } from '@/lib/library/stats'
import { LIBRARY_KIND_LABELS, type LibraryItem } from '@/lib/library/model'

/** The kind colours; an item's own `colour` wins. */
export const LIBRARY_KIND_COLOURS: Record<LibraryItem['kind'], string> = {
  route: '#2563eb',
  track: '#c2410c',
  area: '#7c3aed',
  waypoint: '#0f766e',
  note: '#a16207',
}

export type MapLibraryItem = Pick<LibraryItem, 'id' | 'kind' | 'title' | 'geometry' | 'colour'>

export function libraryFeatures(items: readonly MapLibraryItem[]) {
  const shapes: GeoJSON.Feature[] = []
  const points: Array<GeoJSON.Feature<GeoJSON.Point>> = []
  for (const item of items) {
    const g = item.geometry
    if (!g) continue
    const properties = {
      id: item.id,
      kind: item.kind,
      name: item.title || LIBRARY_KIND_LABELS[item.kind],
      colour: item.colour ?? LIBRARY_KIND_COLOURS[item.kind],
    }
    if (g.type === 'Point')
      points.push({ type: 'Feature', geometry: { type: 'Point', coordinates: g.coordinates }, properties })
    else shapes.push({ type: 'Feature', geometry: g as GeoJSON.Geometry, properties })
  }
  return {
    shapes: { type: 'FeatureCollection', features: shapes } as GeoJSON.FeatureCollection,
    points: { type: 'FeatureCollection', features: points } as GeoJSON.FeatureCollection<GeoJSON.Point>,
  }
}

function hoverHtml(properties: Record<string, unknown>, items: ReadonlyMap<string, MapLibraryItem>) {
  const item = items.get(String(properties.id))
  if (!item) return null
  const stats = itemStats(item)
  const rows: Array<[string, string]> = [['Kind', LIBRARY_KIND_LABELS[item.kind]]]
  if (stats) rows.push(['Length', `${(stats.lengthMetres / 1000).toFixed(1)} km`])
  return mapTooltipHtml({ title: item.title || LIBRARY_KIND_LABELS[item.kind], rows })
}

export function MapLibraryLayer({
  items,
  onItemClick,
  visible = true,
}: {
  items: readonly MapLibraryItem[]
  onItemClick?: (id: string) => void
  visible?: boolean
}) {
  const { shapes, points } = useMemo(() => libraryFeatures(items), [items])
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  return (
    <>
      <MapGeoJsonLayer
        data={shapes}
        color={['get', 'colour']}
        fillOpacity={0.18}
        lineWidth={3}
        lineOpacity={0.9}
        visible={visible}
        idProperty="id"
        hoverHtml={(properties) => hoverHtml(properties, byId)}
        onFeatureClick={onItemClick ? (id) => onItemClick(id) : undefined}
      />
      <MapClusterLayer
        data={points}
        clusterMaxZoom={13}
        clusterRadius={clusterRadius}
        clusterColors={['#0f766e', '#0f766e', '#0f766e']}
        clusterSizes={[14, 18, 22]}
        clusterThresholds={[20, 100]}
        circleStrokeWidth={2}
        circleOpacity={visible ? 0.95 : 0}
        pointColor={['get', 'colour']}
        onPointClick={onItemClick ? (feature) => onItemClick(String(feature.properties?.id)) : undefined}
      />
    </>
  )
}
