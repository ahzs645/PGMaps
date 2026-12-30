import { useEffect, useMemo, type ReactNode } from 'react'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { placeAlong } from '@/lib/goldflow/network'
import type { Study } from '@/lib/goldflow/study'
import { digits, pointFeatures } from './look'

/** What to draw a reach in, and what to say of it. */
export type ReachLook = (reach: number) => { color: string; rows: [string, string][] }

function Fit({ study }: { study: Study }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const ends = study.network.reaches.flatMap(({ x0, y0, x1, y1 }) => [study.toLonLat(x0, y0), study.toLonLat(x1, y1)])
    const [lons, lats] = [ends.map(([lon]) => lon), ends.map(([, lat]) => lat)]
    map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
      padding: 36,
      animate: false,
    })
  }, [map, isLoaded, study])
  return null
}

/** Where one zone ends and the next begins. */
export function ZoneEdges({ study, edges }: { study: Study; edges: readonly number[] }) {
  const data = useMemo(
    () =>
      pointFeatures(
        edges.slice(1, -1).map((metres, zone) => {
          const [x, y] = placeAlong(study.network, metres)
          return { place: study.toLonLat(x, y), properties: { id: zone, metres } }
        }),
      ),
    [study, edges],
  )
  return (
    <MapCircleLayer
      data={data}
      color="#ffffff"
      strokeColor="#0f172a"
      strokeWidth={1.25}
      radius={2.5}
      layerOrder={3}
      hoverHtml={({ id, metres }) =>
        mapTooltipHtml({
          title: `Zone ${Number(id) + 1} meets zone ${Number(id) + 2}`,
          rows: [['Along the creek', `${digits(Number(metres))} m`]],
        })
      }
    />
  )
}

/** The study's creek on a map, coloured reach by reach. An example creek is nowhere, so it lies on a plain sheet. */
export function CreekMap({
  study,
  look,
  onReach,
  children,
}: {
  study: Study
  look: ReachLook
  onReach?: (reach: number) => void
  children?: ReactNode
}) {
  const creek = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: study.network.reaches.map(({ x0, y0, x1, y1 }, id) => ({
        type: 'Feature',
        properties: { id, color: look(id).color },
        geometry: { type: 'LineString', coordinates: [study.toLonLat(x0, y0), study.toLonLat(x1, y1)] },
      })),
    }),
    [study, look],
  )
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border">
      <Map
        center={study.toLonLat(study.network.reaches[0].x0, study.network.reaches[0].y0)}
        zoom={13}
        styles={basemapStyles(study.located ? 'map' : 'none')}
        essentials={study.located}
        controls={<MapControls position="top-right" showZoom showCompass={false} />}
      >
        <Fit study={study} />
        <MapScaleBar position="bottom-left" />
        <MapLineLayer
          data={creek}
          color={['get', 'color']}
          width={6}
          opacity={0.9}
          layerOrder={2}
          onFeatureClick={onReach && ((id) => onReach(Number(id)))}
          hoverHtml={({ id }) => {
            const { length } = study.network.reaches[Number(id)]
            const from = study.network.station[Number(id)]
            return mapTooltipHtml({
              title: `Reach ${Number(id)}`,
              rows: [
                ['Along the creek', `${Math.round(from)} to ${Math.round(from + length)} m`],
                ...look(Number(id)).rows,
              ],
            })
          }}
        />
        {children}
      </Map>
    </div>
  )
}
