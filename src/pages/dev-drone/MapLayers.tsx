import { useEffect, useReducer, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import type { StyleSpecification } from 'maplibre-gl'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapRasterLayer } from '@/components/ui/map-layers'
import { MapOverlay } from '@/components/ui/map-panels'
import { paletteContrast } from '@/lib/paletteScale'
import { mapTooltipHtml, mapPopupHtml } from '@/components/ui/map-tooltip-card'
import { MapRasterHandoff, MapHandoffNote, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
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

const sources = {
  street: {
    tiles: [esri('World_Street_Map')],
    maxZoom: 19,
    attribution: 'Streets © Esri, HERE, Garmin, USGS, NRCan and the GIS User Community',
  },
  satellite: { tiles: [esri('World_Imagery')], maxZoom: 19, attribution: imagery },
  terrain: {
    tiles: [esri('World_Topo_Map')],
    maxZoom: 18,
    attribution: 'Topographic map © Esri, USGS, NRCan, OpenStreetMap contributors and the GIS User Community',
  },
}

export function BasemapLayers({ base }: { base: Basemap }) {
  const key = base === 'hybrid' ? 'satellite' : base
  const handoff = useMapLayerHandoff('drone-base', { key, value: key })
  return (
    <>
      <MapRasterHandoff handoff={handoff} layer={(value) => ({ ...sources[value], layerOrder: 0, fadeDuration: 0 })} />
      <MapHandoffNote handoff={handoff}>Loading the new map. The previous map is still visible.</MapHandoffNote>
      {base === 'hybrid' && (
        <MapRasterLayer
          layerOrder={1}
          maxZoom={16}
          tiles={[esri('Reference/World_Boundaries_and_Places')]}
          attribution="Labels © Esri, HERE and contributors"
        />
      )}
    </>
  )
}

function placeLabel(p: Record<string, unknown>) {
  return { title: String(p.id) + ' · ' + String(p.name), subtitle: p.year ? 'Source year · ' + p.year : undefined }
}
function zoneLabel(p: Record<string, unknown>) {
  return { title: String(p.name), subtitle: String(p.category) + ' · Local GeoJSON' }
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
        hoverHtml={(p) => mapTooltipHtml(zoneLabel(p))}
        clickHtml={(p) => mapPopupHtml(zoneLabel(p))}
      />
      {zones.features.length > 0 && (
        <MapCircleLayer
          data={zones}
          layerOrder={4.1}
          radius={6}
          strokeWidth={2}
          color="#b45309"
          hoverHtml={(p) => mapTooltipHtml(zoneLabel(p))}
          clickHtml={(p) => mapPopupHtml(zoneLabel(p))}
        />
      )}
      <MapCircleLayer
        data={places}
        layerOrder={4}
        radius={6}
        strokeWidth={2}
        color={['match', ['get', 'kind'], 'airport', PLACE_TYPES.airport.color, PLACE_TYPES.heliport.color]}
        hoverHtml={(p) => mapTooltipHtml(placeLabel(p))}
        clickHtml={(p) => mapPopupHtml(placeLabel(p))}
      />
    </>
  )
}

export function RadarLayer({ path }: { path: string }) {
  const { map } = useMap()
  const [failed, setFailed] = useState<string>()
  const handoff = useMapLayerHandoff('drone-radar', { key: path, value: path })
  useEffect(() => {
    if (!map) return
    const listener = map.on('error', (e) => {
      if (e.error.message?.includes('rainviewer.com')) setFailed(path)
    })
    return () => listener.unsubscribe()
  }, [map, path])
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={0.75}
        layer={(value) => ({
          layerOrder: 2,
          maxZoom: 7,
          fadeDuration: 0,
          tiles: ['https://tilecache.rainviewer.com' + value + '/256/{z}/{x}/{y}/2/1_1.png'],
          attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>',
        })}
      />
      <MapHandoffNote handoff={handoff}>
        The previous radar image remains visible until the selected frame loads.
      </MapHandoffNote>
      {failed === path && (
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
