import { useMemo } from 'react'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { LAYERS, type LayerItem } from '@/lib/askMap/sources'
import type { LayerId } from '@/lib/askMap/types'

const hover = (properties: Record<string, unknown>) =>
  mapTooltipHtml({ title: String(properties.title), lines: [String(properties.detail)] })

function AskLayer({ layer, items }: { layer: LayerId; items: LayerItem[] }) {
  const [points, lines] = useMemo(() => {
    const features = items.map(
      ({ id, title, detail, geometry }): GeoJSON.Feature => ({
        type: 'Feature',
        properties: { id, title, detail },
        geometry,
      }),
    )
    const isPoint = ({ geometry }: GeoJSON.Feature) => geometry.type === 'Point' || geometry.type === 'MultiPoint'
    const collection = (part: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: part,
    })
    return [collection(features.filter(isPoint)), collection(features.filter((feature) => !isPoint(feature)))]
  }, [items])
  const { colour } = LAYERS[layer]
  return (
    <>
      <MapLineLayer data={lines} color={colour} width={5} opacity={0.85} hoverHtml={hover} />
      <MapCircleLayer data={points} color={colour} radius={5.5} hoverHtml={hover} />
    </>
  )
}

/** The layers a question turned on. */
export function AskLayers({ layers }: { layers: Partial<Record<LayerId, LayerItem[]>> }) {
  return (Object.entries(layers) as [LayerId, LayerItem[] | undefined][]).map(
    ([layer, items]) => items && <AskLayer key={layer} layer={layer} items={items} />,
  )
}
