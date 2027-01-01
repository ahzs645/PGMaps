import { useMemo } from 'react'
import { isochroneContour, isochroneLines, type IsochroneEdge } from '@pgmaps/geo-toolkit/calculations'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import type { Position } from './walk'

const collection = (geometry?: GeoJSON.Geometry): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: geometry ? [{ type: 'Feature', properties: {}, geometry }] : [],
})

const stroke = ['interpolate', ['linear'], ['zoom'], 11, 0.65, 14, 1.65, 17, 3.5]
const glow = ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 8, 17, 16]

export function WalkLayers({
  edges,
  minutes,
  route,
}: {
  edges: IsochroneEdge[]
  minutes: number | null
  route: Position[]
}) {
  const network = useMemo(
    () => collection({ type: 'MultiLineString', coordinates: edges.map((e) => e.coordinates) }),
    [edges],
  )
  const { streets, area } = useMemo(() => {
    if (minutes === null) return { streets: collection(), area: collection() }
    const lines = isochroneLines(edges, minutes)
    return {
      streets: collection(lines),
      area: collection(isochroneContour(lines, Math.max(8, Math.min(minutes * 2.5, 55)))),
    }
  }, [edges, minutes])
  const path = useMemo(
    () => collection(route.length > 1 ? { type: 'LineString', coordinates: route } : undefined),
    [route],
  )
  return (
    <>
      <MapLineLayer data={network} layerOrder={0} interactive={false} color="#a0b6c7" width={1} opacity={0.23} />
      <MapFillLayer
        data={area}
        sourceKey="walk-area"
        layerOrder={1}
        fillColor="#ffb246"
        fillOpacity={0.14}
        lineColor="#ffc066"
        lineOpacity={0.92}
        lineWidth={1.7}
      />
      <MapLineLayer data={area} layerOrder={2} interactive={false} color="#ff951d" width={9} blur={8} opacity={0.5} />
      <MapLineLayer
        data={streets}
        sourceKey="walk-streets"
        layerOrder={3}
        interactive={false}
        color="#ffa32d"
        width={glow}
        blur={glow}
        opacity={route.length ? 0.2 : 0.72}
      />
      <MapLineLayer
        data={streets}
        sourceKey="walk-streets"
        layerOrder={4}
        interactive={false}
        color="#ffe4a3"
        width={stroke}
        opacity={route.length ? 0.44 : 0.96}
      />
      <MapLineLayer
        data={path}
        sourceKey="walk-route"
        layerOrder={5}
        interactive={false}
        color="#101d2f"
        opacity={0.9}
        width={8}
      />
      <MapLineLayer
        data={path}
        sourceKey="walk-route"
        layerOrder={6}
        interactive={false}
        color="#60caff"
        opacity={1}
        width={5}
      />
    </>
  )
}
