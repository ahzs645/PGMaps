import { useMemo } from 'react'
import { Layer, type LayerProps } from '@maplibre/maplibre-react-native'
import { balanceDensity, stopWeight, type Density, type WeightStops } from '@/lib/mapApps/densityBalance'

type Heat = Extract<LayerProps, { type: 'heatmap' }>
type Paint = NonNullable<Heat['paint']>

/**
 * A heatmap inside its point source, with a strength that suits its own points, as the web page's
 * `DensityLayer` draws it. `balanced={false}` is for settings that already hold a chosen strength.
 */
export function DensityLayer({
  data,
  density,
  weightStops,
  weight,
  balanced = true,
  ...layer
}: {
  id: string
  beforeId: string
  layout: Heat['layout']
  data: GeoJSON.FeatureCollection
  density: Density
  /** `[count, weight, …]` for the count in each point's `weight`. */
  weightStops?: WeightStops
  /** One weight for every point, or an expression. Without it, the number each point carries, or 1. */
  weight?: Paint['heatmap-weight']
  balanced?: boolean
}) {
  const { colorRamp, opacity, radiusStops, intensityStops } = useMemo(
    () =>
      balanced
        ? balanceDensity(density, data, (value) => {
            if (typeof weight === 'number') return weight
            const carried = value == null ? 1 : Number(value)
            return weightStops ? stopWeight(weightStops, carried) : carried
          })
        : density,
    [balanced, density, data, weightStops, weight],
  )
  return (
    <Layer
      {...layer}
      type="heatmap"
      paint={{
        'heatmap-weight':
          weight ??
          (weightStops
            ? ['interpolate', ['linear'], ['coalesce', ['get', 'weight'], 1], ...weightStops]
            : ['coalesce', ['get', 'weight'], 1]),
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], ...colorRamp.flat()],
        'heatmap-opacity':
          typeof opacity === 'number' ? opacity : ['interpolate', ['linear'], ['zoom'], ...opacity.flat()],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], ...radiusStops.flat()],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], ...intensityStops.flat()],
      }}
    />
  )
}
