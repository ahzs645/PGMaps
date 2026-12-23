import { useEffect, useMemo, useRef } from 'react'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { MapLocate } from '@/components/ui/map-locate'
import { MapFillLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { openingView } from '@/lib/forestry/myDefaults/web'
import type { Frame } from '@/lib/forestry/openGround/grid'
import type { GroundLayer } from '@/lib/forestry/openGround/layers'
import type { Bounds, LayerRead } from '@/lib/forestry/openGround/read'
import type { Shape } from '@/lib/geo/albersOverlay'
import type { OfficeLayer } from '@/lib/forestry/officeLayers/model'
import type { OfficeRead } from '@/lib/forestry/officeLayers/web'

const PRINCE_GEORGE: [number, number] = [-122.75, 53.92]
const EVERYWHERE: [number, number][] = [
  [-180, 20],
  [-60, 20],
  [-60, 80],
  [-180, 80],
  [-180, 20],
]
const VIEWS: Record<string, string> = { P: 'Preservation', R: 'Retention', PR: 'Partial retention' }

/** What a hover says about one record: the layer, then the record's own name where it has one. */
function tip({ id, label }: GroundLayer, name: unknown) {
  const own = typeof name === 'string' ? name : ''
  const line = id === 'views' ? VIEWS[own] : id === 'logged' ? own && 'From ' + own : own
  return mapTooltipHtml({ title: label, lines: line ? [line] : [] })
}

/** Moves the map to a box each time a new one is asked for. */
function MoveTo({ to }: { to?: { bounds: Bounds; key: number } }) {
  const { map, isLoaded } = useMap()
  useClearOfSheets()
  const done = useRef(0)
  useEffect(() => {
    if (!map || !isLoaded || !to || done.current === to.key) return
    done.current = to.key
    map.fitBounds(to.bounds, { padding: 32, duration: 0 })
  }, [map, isLoaded, to])
  return null
}

export interface PlanBlockShape {
  name: string
  geometry: Shape
}

export function GroundMap({
  layers,
  reads,
  shown,
  frame,
  picture,
  outline,
  blocks,
  own,
  office,
  officeReads,
  chosen,
  road,
  to,
  onView,
}: {
  layers: readonly GroundLayer[]
  reads: Record<string, LayerRead>
  shown: Record<string, boolean>
  frame?: Frame
  /** The open ground, one pixel a cell. */
  picture?: ImageData
  outline?: Shape[]
  blocks: PlanBlockShape[]
  /** The area picked from the list. */
  chosen?: Shape
  /** The nearest mapped road to it. */
  road?: readonly (readonly number[])[]
  own?: GeoJSON.FeatureCollection
  office: readonly OfficeLayer[]
  officeReads: Record<string, OfficeRead>
  to?: { bounds: Bounds; key: number }
  onView: (read: () => Bounds) => void
}) {
  const place = useMemo(
    () => frame && (frame.corners as React.ComponentProps<typeof MapImageLayer>['coordinates']),
    [frame],
  )
  const edge = useMemo(
    () => outline && collection(outline.map((geometry) => ({ geometry, properties: {} }))),
    [outline],
  )
  const marked = useMemo(() => chosen && collection([{ geometry: chosen, properties: {} }]), [chosen])
  const way = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: road
        ? [
            {
              type: 'Feature' as const,
              properties: {},
              geometry: { type: 'LineString' as const, coordinates: road.map((p) => [...p]) },
            },
          ]
        : [],
    }),
    [road],
  )
  // Records run past the area's edge, so everything outside it is faded.
  const outside = useMemo(
    () =>
      outline &&
      collection([
        {
          geometry: {
            type: 'Polygon' as const,
            coordinates: [
              EVERYWHERE,
              ...outline.flatMap((s) => (s.type === 'Polygon' ? [s.coordinates[0]] : s.coordinates.map((p) => p[0]))),
            ],
          },
          properties: {},
        },
      ]),
    [outline],
  )
  const plan = useMemo(
    () => collection(blocks.map(({ name, geometry }) => ({ geometry, properties: { name } }))),
    [blocks],
  )
  return (
    <Map
      {...openingView({ center: PRINCE_GEORGE, zoom: 9 })}
      controls={
        <MapControls position="top-right" showZoom showCompass showFullscreen>
          <MapLocate />
        </MapControls>
      }
      onMapCreate={(map) =>
        onView(() => {
          const b = map.getBounds()
          return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
        })
      }
    >
      <MoveTo to={to} />
      {picture && place && (
        <MapImageLayer image={picture} coordinates={place} opacity={0.8} resampling="nearest" layerOrder={1} />
      )}
      {layers.map((layer) => {
        const read = reads[layer.id]
        if (!read?.features.length) return null
        const data = { type: 'FeatureCollection' as const, features: read.features }
        const hover = (p: Record<string, unknown>) => tip(layer, p.name)
        return layer.kind === 'line' ? (
          <MapLineLayer
            key={layer.id}
            data={data}
            color={layer.color}
            width={1}
            opacity={0.8}
            visible={!!shown[layer.id]}
            hoverHtml={hover}
            layerOrder={4}
          />
        ) : (
          <MapFillLayer
            key={layer.id}
            data={data}
            fillColor={layer.color}
            fillOpacity={layer.group === 'reference' || layer.group === 'care' ? 0.18 : 0.6}
            lineColor={layer.color}
            lineWidth={layer.group === 'reference' || layer.group === 'care' ? 1.2 : 0.5}
            lineOpacity={0.9}
            visible={!!shown[layer.id]}
            hoverHtml={hover}
            layerOrder={layer.group === 'out' ? 2 : 3}
          />
        )
      })}
      {own && (
        <MapFillLayer
          data={own as never}
          fillColor="#be185d"
          fillOpacity={0.45}
          lineColor="#be185d"
          lineWidth={1}
          visible={!!shown.own}
          layerOrder={3}
        />
      )}
      {office.map((l) => {
        const features = officeReads[l.id]?.features.filter((f) => f.geometry) ?? []
        if (!features.length) return null
        const lines = features.every((f) => /LineString/.test(f.geometry!.type))
        const data = { type: 'FeatureCollection', features: features.map((f) => ({ ...f, type: 'Feature' })) } as never
        const visible = shown[l.id] !== false
        const hover = () => mapTooltipHtml({ title: l.name, lines: [new URL(l.url).host] })
        return lines ? (
          <MapLineLayer
            key={l.id}
            data={data}
            color="#be185d"
            width={1.5}
            visible={visible}
            hoverHtml={hover}
            layerOrder={4}
          />
        ) : (
          <MapFillLayer
            key={l.id}
            data={data}
            fillColor="#be185d"
            fillOpacity={l.use === 'reference' ? 0.12 : 0.45}
            lineColor="#be185d"
            lineWidth={1}
            visible={visible}
            hoverHtml={hover}
            layerOrder={3}
          />
        )
      })}
      {outside && (
        <MapFillLayer
          data={outside}
          fillColor="#d4d8d6"
          fillOpacity={0.72}
          lineWidth={0}
          interactive={false}
          layerOrder={5}
        />
      )}
      {edge && <MapLineLayer data={edge} color="#111827" width={2} opacity={0.9} interactive={false} layerOrder={6} />}
      {road && <MapLineLayer data={way} color="#7c2d12" width={3} interactive={false} />}
      {marked && (
        <MapFillLayer
          data={marked}
          fillColor="#0284c7"
          fillOpacity={0.12}
          lineColor="#0284c7"
          lineWidth={2.5}
          lineOpacity={1}
          interactive={false}
          layerOrder={6}
        />
      )}
      {plan.features.length > 0 && (
        <MapFillLayer
          data={plan}
          fillColor="#111827"
          fillOpacity={0.05}
          lineColor="#111827"
          lineWidth={2}
          lineOpacity={1}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: ['A block in your plan'] })}
          pickPriority={1}
          layerOrder={7}
        />
      )}
    </Map>
  )
}

function collection<P extends object>(rows: { geometry: Shape; properties: P }[]) {
  return {
    type: 'FeatureCollection' as const,
    features: rows.map((row) => ({ type: 'Feature' as const, ...row })),
  }
}
