import { monitorDensity } from '../density'
import { useMemo } from 'react'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import type { AirMonitor } from '../types'

interface AirQualityHeatmapLayerProps {
  monitors: AirMonitor[]
  visible: boolean
}

export function AirQualityHeatmapLayer({ monitors, visible }: AirQualityHeatmapLayerProps) {
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: monitors.map((monitor) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [monitor.longitude, monitor.latitude] },
        properties: { weight: 1 },
      })),
    }),
    [monitors],
  )

  return <MapHeatmapLayer data={data} visible={visible} {...monitorDensity} />
}
