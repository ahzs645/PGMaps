import { useEffect, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapRasterLayer } from '@/components/ui/map-layers'
import { MapHandoffNote, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { imagery, rasterFor, reference, type Basemap } from '@/lib/mapApps/controls'

// Keep the live street style beneath the raster, including the original camera and sources.
// The first layer after the base vector source belongs to the map application.
export function MiniBasemap({ base }: { base: Basemap }) {
  const { map, isLoaded } = useMap()
  const [anchor, setAnchor] = useState<{ beforeId?: string } | null>(null)
  const raster = rasterFor(base)
  useEffect(() => {
    if (!map || !isLoaded || !raster) return
    const place = () => {
      const layers = (map.getStyle()?.layers ?? []).filter((l) => !l.id.startsWith('mini-basemap'))
      // With the plain fallback style the package itself can be the only
      // vector source. It belongs above imagery, just as it does on Streets.
      const first = layers.find(
        (l) =>
          'source' in l && l.type !== 'raster' && l.source !== 'mini-app' && map.getSource(l.source)?.type === 'vector',
      )
      const source = first && 'source' in first ? first.source : undefined
      let last = -1
      layers.forEach((l, i) => {
        if (l.type === 'background' || (source && 'source' in l && l.source === source)) last = i
      })
      setAnchor({ beforeId: layers[last + 1]?.id })
    }
    place()
    map.on('style.load', place)
    return () => {
      map.off('style.load', place)
    }
  }, [map, isLoaded, raster])
  const handoff = useMapLayerHandoff('mini-basemap', raster && anchor ? { key: raster.tiles, value: raster } : null)
  const beforeId = anchor?.beforeId
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        layer={(value) => ({
          tiles: [value.tiles],
          attribution: value.attribution,
          maxZoom: value.maxZoom,
          beforeId,
          addOnStyleLoad: true,
        })}
      />
      {base === 'hybrid' && handoff.shown === imagery && (
        <MapRasterLayer
          id="mini-basemap-reference"
          tiles={[reference.tiles]}
          maxZoom={reference.maxZoom}
          attribution={reference.attribution}
          beforeId={beforeId}
          addOnStyleLoad
        />
      )}
      <MapHandoffNote handoff={handoff}>Loading the new basemap. The previous map is still visible.</MapHandoffNote>
    </>
  )
}
