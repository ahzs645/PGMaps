import { useMemo, useState } from 'react'
import type { FeatureCollection } from 'geojson'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { useMapViewport } from '@/components/ui/map-viewport'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { formatNumber } from '@/lib/format'
import { bands, colorFor, roadWidth, layers, noVolume, type Layer, type TrafficRecord } from './data'

const cityDot = '#456574'
function cityTooltip(p: Record<string, unknown>) {
  return mapTooltipHtml({
    title: `${String(p.StreetName1).trim()} & ${String(p.StreetName2).trim()}`,
    subtitle: `City count ID ${p.CountID} · Location only`,
  })
}

export function Legend({
  layer,
  local,
  summer,
  sites,
}: {
  sites: FeatureCollection
  layer: Layer
  local: boolean
  summer: boolean
}) {
  const [showSites, setShowSites] = useState(true)
  const line = layer === 'roads'
  const volumes = line || layer === 'history'
  return (
    <>
      {local && sites && showSites && (
        <MapCircleLayer
          data={sites}
          idProperty="gisuid"
          color={cityDot}
          strokeWidth={1.3}
          radius={['interpolate', ['linear'], ['zoom'], 9, 2, 12, 4.5, 15, 6]}
          opacity={0.84}
          layerOrder={0}
          hoverHtml={cityTooltip}
          clickHtml={cityTooltip}
        />
      )}
      <MapLegendPanel
        width="fit"
        collapsible
        defaultCollapsed="mobile"
        title={volumes ? 'Vehicles per day' : layers[layer]}
      >
        <div className="space-y-1 text-xs">
          {volumes ? (
            <>
              {bands.map((band) => (
                <LegendItem
                  key={band.min}
                  swatchShape={line ? 'line' : 'circle'}
                  color={band.color}
                  label={band.label}
                />
              ))}
              {line && !local && <LegendItem swatchShape="line" color={noVolume} label="Report only" />}
              <MapLegendNote className="px-0 pt-1">
                {line && !local ? 'Undated map estimates' : summer ? 'July & August average' : 'Annual average'}
              </MapLegendNote>
              {line && <MapLegendNote className="px-0">Wider roads carry more vehicles.</MapLegendNote>}
              {local && sites && (
                <LegendItem
                  className="border-t pt-2"
                  label="City count sites"
                  color={cityDot}
                  active={showSites}
                  onClick={() => setShowSites(!showSites)}
                  value={sites.features.length}
                />
              )}
            </>
          ) : (
            <LegendItem
              label={layer === 'city' ? 'Location only' : layer === 'surveys' ? 'Survey location' : 'Monitoring site'}
              color={colorFor(layer)}
            />
          )}
        </div>
      </MapLegendPanel>
    </>
  )
}

// Declutter the small set of hand-placed highway labels as the camera changes.
// Lines and the complete result list remain selectable at every scale.
function RoadLabels({ rows, selected, onSelect }: Omit<LayerProps, 'layer'>) {
  const { map } = useMap()
  const view = useMapViewport(map)
  if (!map || !view) return null
  const positions: { x: number; y: number }[] = []
  const ordered = selected ? [selected, ...rows.filter((row) => row.id !== selected.id)] : rows
  return ordered.map((row) => {
    const position = map.project(row.anchor)
    if (positions.some((p) => Math.abs(p.x - position.x) < 87 && Math.abs(p.y - position.y) < 47)) return null
    positions.push(position)
    const active = row.id === selected?.id
    const color = colorFor('roads', row.volume)
    return (
      <MapMarker key={row.id} longitude={row.anchor[0]} latitude={row.anchor[1]} onClick={() => onSelect(row)}>
        <MarkerContent>
          <button
            type="button"
            aria-pressed={active}
            aria-label={`${row.title}, ${row.detail}, ${formatNumber(row.volume)} vehicles per day in ${row.year}`}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border-2 bg-background px-2 py-1 text-xs tabular-nums shadow-md transition-transform hover:scale-105 focus-visible:ring-2"
            style={{
              borderColor: active ? 'white' : color,
              backgroundColor: active ? color : undefined,
              color: active ? 'white' : undefined,
            }}
          >
            <strong>{formatNumber(row.volume)}</strong>
            <span className="text-[10px] opacity-80">{row.year}</span>
          </button>
        </MarkerContent>
      </MapMarker>
    )
  })
}

interface LayerProps {
  rows: TrafficRecord[]
  layer: Layer
  selected?: TrafficRecord
  onSelect: (record: TrafficRecord) => void
}

export function TrafficLayers({ rows, layer, selected, onSelect }: LayerProps) {
  const features = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: rows.flatMap((row) =>
        row.geometry
          ? [
              {
                type: 'Feature' as const,
                geometry: row.geometry,
                properties: { id: row.id, width: roadWidth(row.volume), color: colorFor(layer, row.volume) },
              },
            ]
          : [],
      ),
    }),
    [rows, layer],
  )
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows])
  const shared = {
    data: features,
    color: ['get', 'color'],
    onFeatureClick: (id: string) => {
      const row = byId.get(id)
      if (row) onSelect(row)
    },
    hoverHtml: ({ id }: Record<string, unknown>) => {
      const row = byId.get(String(id))
      if (!row) return null
      return mapTooltipHtml({
        title: row.title,
        subtitle: row.detail,
        footer:
          row.volume != null ? `${formatNumber(row.volume)} vehicles/day · ${row.year ?? 'Undated'}` : row.category,
      })
    },
  }
  if (layer !== 'roads')
    return (
      <MapCircleLayer
        {...shared}
        selectedId={selected?.id}
        radius={['interpolate', ['linear'], ['zoom'], 4, 3.5, 11, 6, 15, 9]}
        strokeWidth={1.3}
      />
    )
  const local = !!rows[0]?.readings
  return (
    <>
      <MapLineLayer
        data={features}
        interactive={false}
        sourceKey="traffic-roads"
        layerOrder={1}
        color={['case', ['==', ['get', 'id'], selected?.id ?? ''], '#152540', '#ffffff']}
        width={['+', ['get', 'width'], ['case', ['==', ['get', 'id'], selected?.id ?? ''], 5, 2.5]]}
        opacity={0.93}
      />
      <MapLineLayer {...shared} sourceKey="traffic-roads" layerOrder={2} width={['get', 'width']} opacity={1} />
      {local && <RoadLabels rows={rows} selected={selected} onSelect={onSelect} />}
    </>
  )
}
