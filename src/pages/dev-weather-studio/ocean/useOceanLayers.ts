import type { Map } from 'maplibre-gl'
import { useEffect } from 'react'
import { outline, type OceanOptions } from './enso'

const ID = 'weather-studio-nino'
const CASING = ID + '-casing'

/** Only the measuring region is mapped. Its monthly series has its own dates. */
export function useOceanLayers(map: Map | null, { enabled, region }: OceanOptions): string | null {
  useEffect(() => {
    if (!map || !enabled) return
    const attach = () => {
      if (map.getSource(ID)) return
      map.addSource(ID, { type: 'geojson', data: outline(region), attribution: 'NOAA CPC' })
      map.addLayer({
        id: CASING,
        source: ID,
        type: 'line',
        paint: { 'line-color': '#071523', 'line-width': 5, 'line-opacity': 0.8 },
      })
      map.addLayer({
        id: ID,
        source: ID,
        type: 'line',
        paint: { 'line-color': '#64f4ff', 'line-width': 2.5 },
      })
    }
    if (map.getStyle()?.layers) attach()
    map.on('style.load', attach)
    return () => {
      map.off('style.load', attach)
      if (!map.getStyle()) return
      if (map.getLayer(ID)) map.removeLayer(ID)
      if (map.getLayer(CASING)) map.removeLayer(CASING)
      if (map.getSource(ID)) map.removeSource(ID)
    }
  }, [map, enabled, region])
  return map && enabled ? `NOAA CPC · Niño ${region} region` : null
}
