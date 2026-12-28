import { LegendList } from '@/components/ui/legend-list'
import { useMemo, useState } from 'react'
import type { StyleSpecification } from 'maplibre-gl'
import { Map, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { LegendItem } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { display, type Allocation, type MillStudy } from './cases'

const ink = { sample: '#d97706', flow: '#0d9488', mill: '#2563eb', closed: '#dc2626' }

// Keep the local TSA outline and flows visible when basemap tiles are unavailable.
const offline: StyleSpecification = { version: 8, sources: {}, layers: [] }
const fallback = { light: offline, dark: offline }

function layers(study: MillStudy, model: Allocation) {
  const boundary: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: study.shape }],
  }
  const points: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: study.points.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: {
        id: p.id,
        share: p.share,
        assigned: model.flows.reduce((sum, f) => sum + (f.block === p.id ? f.m3 : 0), 0),
      },
    })),
  }
  const mills: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: study.mills.map((m) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
      properties: {
        id: m.id,
        city: m.city,
        closed: m.id === model.closed,
        color: m.id === model.closed ? ink.closed : ink.mill,
      },
    })),
  }
  const max = Math.max(1, ...study.models.flatMap((m) => m.flows.map((f) => f.m3)))
  const flows: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: model.flows.flatMap((f): GeoJSON.Feature[] => {
      const p = study.points.find((p) => p.id === f.block)
      const m = study.mills.find((m) => m.id === f.facility)
      if (!p || !m) return []
      return [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [p.lon, p.lat],
              [m.lon, m.lat],
            ],
          },
          properties: { ...f, width: 1 + (5 * f.m3) / max },
        },
      ]
    }),
  }
  const endpoints = [...study.points, ...study.mills]
  const lon = endpoints.map((p) => p.lon)
  const lat = endpoints.map((p) => p.lat)
  const bounds: [number, number, number, number] = [
    Math.min(...lon),
    Math.min(...lat),
    Math.max(...lon),
    Math.max(...lat),
  ]
  return { boundary, points, mills, flows, bounds }
}

export function FlowMap({
  study,
  model,
  onToggle,
}: {
  study: MillStudy
  model: Allocation
  onToggle: (id: string) => void
}) {
  const [failed, setFailed] = useState(false)
  const geo = useMemo(() => layers(study, model), [study, model])
  if (failed || !study.points.length || !study.mills.length) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Map unavailable. The tables show all destinations and allocations.
      </p>
    )
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="relative h-80 overflow-hidden rounded-md border lg:h-96">
        <Map
          bounds={geo.bounds}
          fallbackStyles={fallback}
          styleTimeoutMs={4000}
          fitBoundsOptions={{ padding: 34 }}
          controls={WORKSPACE_MAP_CONTROLS}
          onCreateError={() => setFailed(true)}
          containerProps={{ 'aria-label': 'Supply points and mill allocations' }}
        >
          <MapFillLayer
            data={geo.boundary}
            interactive={false}
            fillColor={ink.flow}
            fillOpacity={0.06}
            lineColor={ink.flow}
            lineWidth={1}
          />
          <MapLineLayer
            data={geo.flows}
            color={ink.flow}
            width={['get', 'width']}
            opacity={0.8}
            hoverHtml={(p) =>
              mapTooltipHtml({
                title: p.block + ' → ' + p.facility,
                lines: [display(Number(p.m3)) + ' m³ · ' + display(Number(p.km), 1) + ' km modelled'],
              })
            }
          />
          <MapCircleLayer
            data={geo.points}
            color={ink.sample}
            radius={4}
            strokeColor="#ffffff"
            strokeWidth={1}
            pickPriority={1}
            hoverHtml={(p) =>
              mapTooltipHtml({
                title: 'Supply point ' + p.id,
                lines: [display(Number(p.share)) + ' m³ sample share', display(Number(p.assigned)) + ' m³ allocated'],
              })
            }
          />
          <MapCircleLayer
            data={geo.mills}
            idProperty="id"
            color={['get', 'color']}
            radius={7}
            strokeColor="#ffffff"
            strokeWidth={2}
            pickPriority={2}
            onFeatureClick={onToggle}
            hoverHtml={(p) =>
              mapTooltipHtml({
                title: p.city + ' · ' + p.id,
                lines: [p.closed ? 'Select to restore the baseline' : 'Select to test unavailability'],
              })
            }
          />
        </Map>
      </div>
      <LegendList className="flex flex-wrap gap-x-4 gap-y-1 space-y-0">
        <LegendItem label="Sample point" swatchShape="circle" color={ink.sample} />
        <LegendItem label="Allocation" swatchShape="line" color={ink.flow} />
        <LegendItem label="Mill" swatchShape="circle" color={ink.mill} />
        <LegendItem label="Unavailable" swatchShape="circle" color={ink.closed} />
      </LegendList>
      <p className="text-xs text-muted-foreground">
        Select a mill to test it. Thicker lines carry more volume. Straight lines connect endpoints only. Every modelled
        route includes potential road construction.
      </p>
    </div>
  )
}
