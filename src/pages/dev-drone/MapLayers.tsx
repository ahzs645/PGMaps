import { useEffect, useReducer, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import type { StyleSpecification } from 'maplibre-gl'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapRasterLayer } from '@/components/ui/map-layers'
import { MapOverlay } from '@/components/ui/map-panels'
import { paletteContrast } from '@/lib/paletteScale'
import { escapeHtml } from '@/lib/escapeHtml'
import { PLACE_TYPES, type Places, type Zones } from './aviation'
import { FORECAST, metricAt, windAt, type Height, type Metric, type Sample, type Site } from './weather'

export const BASEMAPS = [
  { value: 'street', label: 'Street' },
  { value: 'satellite', label: 'Satellite' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'terrain', label: 'Terrain' },
] as const
export type Basemap = (typeof BASEMAPS)[number]['value']

const backdrop: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e3ebf0' } }],
}
export const STYLES = { light: backdrop, dark: backdrop }

const esri = (service: string) =>
  'https://services.arcgisonline.com/ArcGIS/rest/services/' + service + '/MapServer/tile/{z}/{y}/{x}'
const imagery = 'Tiles © Esri, Vantor, Earthstar Geographics and the GIS User Community'

export function BasemapLayers({ base }: { base: Basemap }) {
  return (
    <>
      {base === 'street' && (
        <MapRasterLayer
          layerOrder={0}
          maxZoom={19}
          tiles={[esri('World_Street_Map')]}
          attribution="Streets © Esri, HERE, Garmin, USGS, NRCan and the GIS User Community"
        />
      )}
      {(base === 'satellite' || base === 'hybrid') && (
        <MapRasterLayer layerOrder={0} maxZoom={19} tiles={[esri('World_Imagery')]} attribution={imagery} />
      )}
      {base === 'hybrid' && (
        <MapRasterLayer
          layerOrder={1}
          maxZoom={16}
          tiles={[esri('Reference/World_Boundaries_and_Places')]}
          attribution="Labels © Esri, HERE and contributors"
        />
      )}
      {base === 'terrain' && (
        <MapRasterLayer
          layerOrder={0}
          maxZoom={18}
          tiles={[esri('World_Topo_Map')]}
          attribution="Topographic map © Esri, USGS, NRCan, OpenStreetMap contributors and the GIS User Community"
        />
      )}
    </>
  )
}

function placeLabel(p: Record<string, unknown>) {
  return (
    '<strong>' +
    escapeHtml(p.id) +
    '</strong> · ' +
    escapeHtml(p.name) +
    (p.year ? '<br>Source year · ' + escapeHtml(p.year) : '')
  )
}
function zoneLabel(p: Record<string, unknown>) {
  return '<strong>' + escapeHtml(p.name) + '</strong><br/>' + escapeHtml(p.category) + ' · Local GeoJSON'
}
export function AviationLayers({ places, zones }: { places: Places; zones: Zones }) {
  return (
    <>
      <MapFillLayer
        data={zones}
        layerOrder={3.2}
        fillColor="#d97706"
        fillOpacity={0.21}
        lineColor="#b45309"
        lineWidth={2}
        lineOpacity={1}
        hoverHtml={zoneLabel}
        clickHtml={zoneLabel}
      />
      {zones.features.length > 0 && (
        <MapCircleLayer
          data={zones}
          layerOrder={4.1}
          radius={6}
          strokeWidth={2}
          color="#b45309"
          hoverHtml={zoneLabel}
          clickHtml={zoneLabel}
        />
      )}
      <MapCircleLayer
        data={places}
        layerOrder={4}
        radius={6}
        strokeWidth={2}
        color={['match', ['get', 'kind'], 'airport', PLACE_TYPES.airport.color, PLACE_TYPES.heliport.color]}
        hoverHtml={placeLabel}
        clickHtml={placeLabel}
      />
    </>
  )
}

export function RadarLayer({ path }: { path: string }) {
  const { map } = useMap()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!map) return
    const listener = map.on('error', (e) => {
      if (e.error.message?.includes('rainviewer.com')) setFailed(true)
    })
    return () => listener.unsubscribe()
  }, [map])
  return (
    <>
      <MapRasterLayer
        layerOrder={2}
        maxZoom={7}
        opacity={0.75}
        tiles={['https://tilecache.rainviewer.com' + path + '/256/{z}/{x}/{y}/2/1_1.png']}
        attribution='<a href="https://www.rainviewer.com/">RainViewer</a>'
      />
      {failed && (
        <MapOverlay position="top-center" className="p-2 text-xs">
          Some radar tiles failed to load.
        </MapOverlay>
      )}
    </>
  )
}

export function ForecastMarkers({
  site,
  samples,
  metric,
  hour,
  height,
}: {
  site: Site
  samples: Sample[]
  metric: Metric
  hour: number
  height: Height
}) {
  const { map, isLoaded } = useMap()
  const [, updateView] = useReducer((v: number) => v + 1, 0)
  useEffect(() => {
    if (!map) return
    const listener = map.on('moveend', updateView)
    return () => listener.unsubscribe()
  }, [map])
  if (!map || !isLoaded) return null
  const occupied = [map.project(site)]
  const { unit, scale } = FORECAST[metric]
  return (
    <>
      {samples.slice(1).map((sample) => {
        const { latitude, longitude } = sample
        const value = metricAt(sample, metric, hour, height)
        if (value === null) return null
        // Model cells can coincide. Thin labels in screen pixels without
        // moving a sample away from the location returned by the model.
        const point = map.project([longitude, latitude])
        if (occupied.some((p) => Math.abs(p.x - point.x) < 72 && Math.abs(p.y - point.y) < 68)) return null
        occupied.push(point)
        const backgroundColor = scale.colorForValue(value)
        const color =
          paletteContrast(backgroundColor, '#111827') > paletteContrast(backgroundColor, '#ffffff')
            ? '#111827'
            : '#ffffff'
        const direction = windAt(sample, hour, height).from
        return (
          <MapMarker
            key={latitude + '/' + longitude}
            latitude={latitude}
            longitude={longitude}
            className="pointer-events-none"
          >
            <MarkerContent
              style={{ backgroundColor, color }}
              className="flex items-center gap-1 rounded-full border border-white px-2 py-1 text-xs font-semibold tabular-nums shadow-md"
            >
              {metric === 'wind' && direction !== null && value > 0 && (
                <ArrowUp
                  size={16}
                  strokeWidth={3}
                  style={{ transform: 'rotate(' + (direction + 180 - map.getBearing()) + 'deg)' }}
                />
              )}
              <span>
                {value.toFixed(metric === 'pressure' ? 0 : 1)}
                <span className="sr-only"> {unit}</span>
              </span>
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}
