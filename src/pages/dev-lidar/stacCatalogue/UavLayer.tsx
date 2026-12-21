import { useMemo } from 'react'
import { MapGeoJsonLayer, MapRasterLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { UAV_CREDIT } from '@/lib/lidar/stacCatalogue'
import type { UavFlight } from '@/lib/uavImagery/uavCatalogue'
import { registerUavTiles, registerUavTileSet } from '@/lib/uavImagery/uavTileProtocol'
import { UAV_TILE_MAX_ZOOM, UAV_TILE_MIN_ZOOM, UAV_TILE_SIZE, uavTileUrl } from '@/lib/uavImagery/uavTiles'
import { flightOutlines } from './catalogueView'

export const UAV_LAYER_ID = 'lidar-catalogue-uav'
const OUTLINE_COLOUR = '#db2777'

/**
 * New Graph Environment's UAV orthophotos as one tile layer (`pgmaps-uav://`), read from their S3 COGs
 * in a worker as the map moves, and every flight's outline at all zooms. The tile set is named by the
 * images it holds, so it is registered once and the layer is never remounted; switching it off only
 * hides it.
 */
export function UavLayer({ flights, visible }: { flights: readonly UavFlight[]; visible: boolean }) {
  const orthophotos = useMemo(() => flights.flatMap((flight) => flight.images.orthophoto ?? []), [flights])
  const set = useMemo(() => {
    const name = `ortho-${orthophotos.length}-${
      orthophotos
        .map((image) => image.date)
        .sort()
        .at(-1) ?? ''
    }`
    registerUavTiles()
    registerUavTileSet(name, orthophotos)
    return name
  }, [orthophotos])
  const outlines = useMemo(() => flightOutlines(flights), [flights])
  return (
    <>
      <MapRasterLayer
        id={UAV_LAYER_ID}
        tiles={[uavTileUrl(set)]}
        tileSize={UAV_TILE_SIZE}
        minZoom={UAV_TILE_MIN_ZOOM}
        maxZoom={UAV_TILE_MAX_ZOOM}
        visible={visible}
        attribution={UAV_CREDIT}
        layerOrder={5}
      />
      <MapGeoJsonLayer
        data={outlines}
        layerOrder={6}
        idProperty="id"
        color={OUTLINE_COLOUR}
        fillOpacity={0}
        lineWidth={2}
        lineOpacity={0.9}
        visible={visible}
        hoverHtml={(p) =>
          mapTooltipHtml({
            title: String(p.title),
            subtitle: `UAV flight ${String(p.date)}${p.watershed ? ` · ${String(p.watershed)}` : ''}`,
          })
        }
      />
    </>
  )
}
