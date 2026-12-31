/** What every focused area is drawn in: the map outside it dimmed, and its outline. */
import { useMemo } from 'react'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'

import { MapFillLayer } from '@/components/ui/map-layers'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'

import { outsideMask } from './focusShapes'

export function FocusFrame({ shape }: { shape: AreaShape }) {
  const area = useMemo<FeatureCollection<Polygon | MultiPolygon>>(
    () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: shape }] }),
    [shape],
  )
  const mask = useMemo<FeatureCollection>(
    () => ({ type: 'FeatureCollection', features: [outsideMask(shape)] }),
    [shape],
  )
  return (
    <>
      <MapFillLayer
        layerOrder={22}
        data={mask}
        fillColor="#0f172a"
        fillOpacity={0.45}
        lineOpacity={0}
        interactive={false}
      />
      <MapFillLayer
        layerOrder={23}
        data={area}
        fillColor="#000000"
        fillOpacity={0}
        lineColor="#0f172a"
        lineWidth={2}
        lineOpacity={0.9}
        interactive={false}
      />
    </>
  )
}
