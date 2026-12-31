import { useEffect, useMemo } from 'react'
import { useMap } from '@/components/ui/map'
import { MapHeatmapLayer, type MapHeatmapLayerProps } from '@/components/ui/map-layers'
import { balanceDensity, stopWeight, type Density, type WeightStops } from '@/lib/mapApps/densityBalance'

const POINT_LAYER = /^(clusters|unclustered-point)-/

/**
 * The heatmaps' move beneath the clustered points, or undefined when they are already there. A layer
 * switched on later is added on top, where a heatmap would hide the clusters' counts.
 */
export function heatmapsBeneathPoints(order: readonly string[]) {
  const first = order.findIndex((id) => POINT_LAYER.test(id))
  if (first < 0) return
  const move = order.slice(first).filter((id) => id.startsWith('heatmap-layer-'))
  return move.length ? { move, before: order[first] } : undefined
}

/**
 * A heatmap whose strength suits its own points, so thousands in one city still show where it is
 * busiest. Use this in place of `MapHeatmapLayer` with fixed `intensityStops`; PGMaps Field balances
 * the same settings the same way.
 */
export function DensityLayer({
  data,
  density,
  weightStops,
  visible,
}: Pick<MapHeatmapLayerProps, 'data' | 'visible'> & {
  density: Density
  /** `[count, weight, …]` for the count in each point's `weight`. Without it that number is the weight. */
  weightStops?: WeightStops
}) {
  const { map, isLoaded } = useMap()
  // The layer's own effect has added it by the time this one runs.
  useEffect(() => {
    if (!map || !isLoaded) return
    const place = heatmapsBeneathPoints(map.getLayersOrder())
    place?.move.forEach((id) => map.moveLayer(id, place.before))
  }, [map, isLoaded])
  const balanced = useMemo(
    () =>
      balanceDensity(density, data, (value) => {
        const weight = value == null ? 1 : Number(value)
        return weightStops ? stopWeight(weightStops, weight) : weight
      }),
    [density, data, weightStops],
  )
  const weight = useMemo(
    () => (weightStops ? ['interpolate', ['linear'], ['coalesce', ['get', 'weight'], 1], ...weightStops] : undefined),
    [weightStops],
  )
  return (
    <MapHeatmapLayer data={data} visible={visible} weight={weight as MapHeatmapLayerProps['weight']} {...balanced} />
  )
}
