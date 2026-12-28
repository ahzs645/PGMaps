import { useMemo } from 'react'
import { DensityLayer } from '@/components/map/DensityLayer'
import { explorerDensity } from '@/lib/mapApps/explorerDensity'

export interface HeatmapDataset {
  id: string
  label: string
  points: Array<{ lng: number; lat: number; weight?: number }>
  color: [string, string, string, string] // 4 stops: low, mid-low, mid-high, high
}

interface HeatmapMashupLayerProps {
  datasets: HeatmapDataset[]
  visible: boolean
}

export function HeatmapMashupLayer({ datasets, visible }: HeatmapMashupLayerProps) {
  const layers = useMemo(
    () =>
      datasets.map((ds) => ({
        id: ds.id,
        density: explorerDensity(ds.color),
        data: {
          type: 'FeatureCollection' as const,
          features: ds.points.map((p) => ({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
            properties: { weight: p.weight ?? 1 },
          })),
        },
      })),
    [datasets],
  )

  return (
    <>
      {layers.map((layer) => (
        <DensityLayer key={layer.id} data={layer.data} visible={visible} density={layer.density} />
      ))}
    </>
  )
}
