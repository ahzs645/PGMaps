import { useMemo } from 'react'
import { MapPieClusterLayer } from '@/components/ui/map-layers'
import { clusterRadius } from '@/lib/mapApps/clusters'

/** The wedge for a colour the page did not list. */
const OTHER = '#64748b'

/**
 * One set of numbered rings for points of several categories, split by colour as PGMaps Field draws
 * them. A cluster layer for each category groups its own points only, so their circles pile up on
 * each other. Pass `colors` as a constant: a new list rebuilds the source and blinks every ring.
 */
export function CategoryClusterLayer<P extends GeoJSON.GeoJsonProperties>({
  data,
  colors,
  describe,
  onPointClick,
}: {
  data: readonly GeoJSON.Feature<GeoJSON.Point, P>[]
  colors: readonly string[]
  /** Memoize it. The title and subtitle are for records too close together to tell apart. */
  describe: (feature: GeoJSON.Feature<GeoJSON.Point, P>) => {
    id: string | number
    color: string
    title: string
    subtitle?: string
  }
  onPointClick: (id: string) => void
}) {
  const bandColors = useMemo(() => [...new Set([...colors, OTHER])], [colors])
  const clusterData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    const bands = new Map(bandColors.map((color, index) => [color, index]))
    return {
      type: 'FeatureCollection',
      features: data.map((feature) => {
        const { id, color, title, subtitle } = describe(feature)
        return {
          type: 'Feature',
          geometry: feature.geometry,
          properties: {
            color,
            bandIndex: bands.get(color) ?? bandColors.indexOf(OTHER),
            featureKey: String(id),
            spiderTitle: title,
            spiderSubtitle: subtitle ?? '',
          },
        }
      }),
    }
  }, [data, bandColors, describe])
  return (
    <MapPieClusterLayer
      data={clusterData}
      bandColors={bandColors}
      clusterRadius={clusterRadius}
      expandOverlappingPoints
      onPointClick={(properties) => {
        const id = String(properties.featureKey ?? '')
        if (id) onPointClick(id)
      }}
    />
  )
}
