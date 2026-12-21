import { useEffect, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import { warsDensity, warsRecordWeight, type WarsHeatmapSettings } from './warsDensity'
import { relativeWarsIntensity, warsWeight } from './warsHeatmapDensity'

export function WarsHeatmapLayer({
  data,
  settings,
}: {
  data: GeoJSON.FeatureCollection<GeoJSON.Point>
  settings: WarsHeatmapSettings
}) {
  const { map, isLoaded } = useMap()
  const [relativeIntensity, setRelativeIntensity] = useState(1)

  useEffect(() => {
    if (!map || !isLoaded || settings.scale !== 'relative') return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const { clientWidth: width, clientHeight: height } = map.getCanvas()
        const points = data.features.map((feature) => {
          const [longitude, latitude] = feature.geometry.coordinates
          const { x, y } = map.project([longitude, latitude])
          const quantity = Number(feature.properties?.weight)
          return {
            x,
            y,
            weight: warsWeight(settings.weighting, quantity),
          }
        })
        setRelativeIntensity(
          relativeWarsIntensity(points, width, height, map.getZoom(), settings.radius, settings.intensity),
        )
      })
    }
    schedule()
    map.on('moveend', schedule)
    map.on('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      map.off('moveend', schedule)
      map.off('resize', schedule)
    }
  }, [data, isLoaded, map, settings.scale, settings.radius, settings.weighting, settings.intensity])

  return (
    <MapHeatmapLayer
      data={data}
      weight={settings.weighting === 'records' ? warsRecordWeight : ['*', ['get', 'weight'], warsRecordWeight]}
      {...warsDensity(settings, relativeIntensity)}
    />
  )
}
