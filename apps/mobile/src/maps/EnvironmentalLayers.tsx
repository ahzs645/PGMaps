import { memo, useMemo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { FLOOD_BASIN_PAINT } from '@/maps/pgdata/floodData'
import { SURFACE_CREDIT, SURFACE_ID, surfaceLayer } from '@/maps/pgdata/surfaceTemperature'
import type { Workspace } from './useMapWorkspace'
import { above } from './layerOrder'
import { RasterFrames } from './RasterFrames'

export const BasinsLayer = memo(function BasinsLayer({
  overlay: { basins, visible },
}: {
  overlay: NonNullable<NonNullable<Workspace['extras']['flood']>['overlay']>
}) {
  const data = useMemo(() => JSON.stringify(basins), [basins])
  const visibility = visible ? 'visible' : 'none'
  return (
    <GeoJSONSource id="flood-snow-basins" data={data}>
      <Layer
        type="fill"
        id="flood-basin-fill"
        beforeId={above.shapes}
        layout={{ visibility }}
        paint={FLOOD_BASIN_PAINT.fill}
      />
      <Layer
        type="line"
        id="flood-basin-line"
        beforeId={above.shapes}
        layout={{ visibility }}
        paint={FLOOD_BASIN_PAINT.line}
      />
    </GeoJSONSource>
  )
})

export function SurfaceRaster({ state: { choice, frames } }: { state: NonNullable<Workspace['extras']['surface']> }) {
  const { tileSize, maxZoom } = surfaceLayer(choice.date)
  return (
    <RasterFrames
      name={SURFACE_ID}
      enabled={choice.enabled}
      frames={frames}
      template={(date) => surfaceLayer(date).tiles[0]}
      opacity={choice.opacity / 100}
      beforeId={above.shapes}
      tileSize={tileSize}
      attribution={SURFACE_CREDIT}
      maxZoom={maxZoom}
    />
  )
}
