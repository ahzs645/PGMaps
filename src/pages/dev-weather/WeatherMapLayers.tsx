import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { MapHandoffNote, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { belowAnchorMoves, firstSymbolLayerId } from '@/lib/layerGallery/order'
import { ALERT_TYPE_LABEL, type AlertType } from '@/lib/weather/alerts'
import { GEOMET_CREDIT, GEOMET_LAYERS, tileTemplate, type GeometLayerKey } from '@/lib/weather/geomet'
import { fetchForCache, useTilePrefetch } from '@/components/ui/map-tile-prefetch'
import type { ColourTable } from '@/lib/weather/colourTable'
import { MOSAIC_CREDIT, mosaicTileTemplate } from '@/lib/weather/nexrad'
import {
  FORECAST_CREDIT,
  FORECAST_TILE_SIZE,
  forecastRequestKey,
  forecastRequestTiles,
  type ForecastRequest,
} from '@/lib/weather/forecastLayers'
import { NexradLayer } from './NexradLayer'
import type { DecodedScan } from './nexradScan'
import { RADAR_TILE_SIZE, radarTileUrl, warmRadarTile, type RadarLayerKey } from './radarTileProtocol'
import type { AlertCollection } from './weatherData'
import { WeatherPoints, type WeatherPointsProps } from './WeatherPoints'

/** One weather raster as asked for: which layer, at which of its times, in which colours. */
export interface RasterRequest {
  /** A GeoMet layer, or NOAA's US reflectivity mosaic. */
  layer: GeometLayerKey | 'usMosaic'
  time: string
  /** For radar only: a registered colour table's id, or null for GeoMet's own style. */
  table?: string | null
}

const requestKey = (request: RasterRequest) => `${request.layer}|${request.time}|${request.table ?? ''}`

export function rasterTiles(request: RasterRequest): string {
  if (request.layer === 'usMosaic') return mosaicTileTemplate(request.time, RADAR_TILE_SIZE)
  const layer = GEOMET_LAYERS[request.layer]
  if (request.table && (request.layer === 'radarRain' || request.layer === 'radarSnow'))
    return radarTileUrl(request.layer as RadarLayerKey, request.time, request.table)
  return tileTemplate(layer.name, { style: layer.style, time: request.time, size: RADAR_TILE_SIZE })
}

/** The first label layer of the basemap, kept as the style changes: weather draws under the labels. */
function useLabelAnchor(): string | undefined {
  const { map, isLoaded } = useMap()
  const [anchor, setAnchor] = useState<string | undefined>()
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => setAnchor(firstSymbolLayerId(map.getStyle()?.layers ?? []))
    read()
    map.on('styledata', read)
    return () => {
      map.off('styledata', read)
    }
  }, [isLoaded, map])
  return anchor
}

/**
 * The weather rasters top first, each with its hand-off's second layer: lightning, a NEXRAD site's
 * scan, ECCC's radar, NOAA's US mosaic, the radar's range, a model forecast, satellite.
 */
const STACK = [
  'weather-lightning',
  'weather-nexrad',
  'weather-radar',
  'weather-usmosaic',
  'weather-coverage',
  'weather-forecast',
  'weather-satellite',
].flatMap((id) => [id, `${id}-handoff`])

/**
 * Keeps the weather rasters in their order under the labels. Each layer is added under the labels
 * as it arrives, so the latest frame or the last layer turned on would otherwise sit on top
 * (satellite over radar). Runs on every style change and moves nothing once in order.
 */
function useWeatherStack(anchor: string | undefined) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !anchor) return
    const order = () => {
      const layers = map.getStyle()?.layers ?? []
      for (const [layer, before] of belowAnchorMoves(layers, STACK, anchor)) map.moveLayer(layer, before)
    }
    order()
    map.on('styledata', order)
    return () => {
      map.off('styledata', order)
    }
  }, [anchor, isLoaded, map])
}

/**
 * A weather raster that steps through its times without a blank: each new frame loads behind the
 * one on show and replaces it in one frame (the shared hand-off). Played faster than tiles arrive,
 * it skips frames rather than stacking them.
 */
function WeatherRaster({ id, request, beforeId }: { id: string; request: RasterRequest | null; beforeId?: string }) {
  const handoff = useMapLayerHandoff(id, request ? { key: requestKey(request), value: request } : null)
  const opacity = !request ? 1 : request.layer === 'usMosaic' ? 0.8 : GEOMET_LAYERS[request.layer].opacity
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={opacity}
        layer={(value) => ({
          tiles: [rasterTiles(value)],
          tileSize: RADAR_TILE_SIZE,
          attribution: value.layer === 'usMosaic' ? MOSAIC_CREDIT : GEOMET_CREDIT,
          resampling: value.layer.startsWith('goes') ? 'linear' : 'nearest',
          fadeDuration: 0,
          beforeId,
        })}
      />
      {id === 'weather-radar' && (
        <MapHandoffNote handoff={handoff}>
          Loading the next radar frame. The map still shows the previous one.
        </MapHandoffNote>
      )}
    </>
  )
}

/** The forecast on show, its opacity and the valid time a step or the player goes to next (warmed for the view). */
export interface ForecastLayerRequest {
  request: ForecastRequest | null
  opacity: number
  next: ForecastRequest | null
}

/**
 * A model forecast from GeoMet that changes hour, model or field without a blank: the shared hand-off, as the
 * radar's frames. Opacity changes the paint in place; only a new request is a new layer.
 */
function ForecastRaster({ forecast, beforeId }: { forecast: ForecastLayerRequest; beforeId?: string }) {
  const { request, opacity, next } = forecast
  const handoff = useMapLayerHandoff(
    'weather-forecast',
    request ? { key: forecastRequestKey(request), value: request } : null,
  )
  const { map, isLoaded } = useMap()
  const nextTiles = next ? forecastRequestTiles(next) : null
  const templates = useMemo(() => (nextTiles ? [nextTiles] : null), [nextTiles])
  useTilePrefetch(isLoaded ? map : null, { templates, tileSize: FORECAST_TILE_SIZE, maxTiles: 16, load: fetchForCache })
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={opacity}
        layer={(value) => ({
          tiles: [forecastRequestTiles(value) ?? ''],
          tileSize: FORECAST_TILE_SIZE,
          attribution: FORECAST_CREDIT,
          resampling: 'nearest',
          fadeDuration: 0,
          beforeId,
        })}
      />
      <MapHandoffNote handoff={handoff}>
        Loading the next forecast hour. The map still shows the last one.
      </MapHandoffNote>
    </>
  )
}

const ALERT_FILL = ['get', 'colour'] as unknown as string

/** Loads a tile to warm: the radar protocol's own reader for its URLs, the browser's cache for the rest. */
const warmTile = (url: string, signal: AbortSignal) =>
  url.startsWith('http') ? fetchForCache(url, signal) : warmRadarTile(url, signal)

/**
 * Warms the timeline's neighbouring frames for the view on show (the next first, then the one
 * before), so a step or the player finds them read. Only rasters that change with the frame.
 */
function PrefetchFrames({ requests }: { requests: RasterRequest[] }) {
  const { map, isLoaded } = useMap()
  const templates = useMemo(() => [...new Set(requests.map(rasterTiles))], [requests])
  useTilePrefetch(isLoaded ? map : null, {
    templates: templates.length ? templates : null,
    tileSize: RADAR_TILE_SIZE,
    maxTiles: 16,
    load: warmTile,
  })
  return null
}

export function WeatherMapLayers({
  satellite,
  forecast,
  coverage,
  radar,
  usMosaic,
  lightning,
  nexrad,
  nexradTable,
  prefetch,
  points,
  alerts,
  selectedAlertIds,
  onAlertClick,
}: {
  satellite: RasterRequest | null
  /** The Forecast group's raster; absent while the group is off. */
  forecast?: ForecastLayerRequest
  coverage: RasterRequest | null
  radar: RasterRequest | null
  usMosaic: RasterRequest | null
  lightning: RasterRequest | null
  nexrad: (DecodedScan & { key: string }) | null
  /** The page's radar colour table, which NEXRAD reflectivity takes too. */
  nexradTable: ColourTable | null
  /** The neighbouring frames to warm. */
  prefetch: RasterRequest[]
  points: WeatherPointsProps
  alerts: AlertCollection | null
  selectedAlertIds: readonly string[]
  onAlertClick: (id: string) => void
}) {
  const beforeId = useLabelAnchor()
  useWeatherStack(beforeId)
  return (
    <>
      {/* Bottom to top: satellite, a model forecast, the radar's no-data shading, the US mosaic, radar, a NEXRAD scan, lightning; alerts and points over the labels' base. */}
      <WeatherRaster id="weather-satellite" request={satellite} beforeId={beforeId} />
      {forecast && <ForecastRaster forecast={forecast} beforeId={beforeId} />}
      <WeatherRaster id="weather-coverage" request={coverage} beforeId={beforeId} />
      <WeatherRaster id="weather-usmosaic" request={usMosaic} beforeId={beforeId} />
      <WeatherRaster id="weather-radar" request={radar} beforeId={beforeId} />
      <NexradLayer scan={nexrad} pageTable={nexradTable} beforeId={beforeId} />
      <WeatherRaster id="weather-lightning" request={lightning} beforeId={beforeId} />
      <PrefetchFrames requests={prefetch} />
      {alerts && (
        <MapFillLayer
          data={alerts}
          fillColor={ALERT_FILL}
          fillOpacity={0.18}
          lineColor={ALERT_FILL}
          lineWidth={1.6}
          lineOpacity={0.9}
          idProperty="id"
          selectedIds={selectedAlertIds}
          selectionColor="#0ea5e9"
          selectionWidth={3}
          onFeatureClick={(id) => onAlertClick(id)}
          hoverHtml={(properties) =>
            mapTooltipHtml({
              title: String(properties.shortName ?? properties.name ?? 'Alert'),
              subtitle: `${ALERT_TYPE_LABEL[(properties.type as AlertType) ?? 'other'] ?? 'Alert'} · ${String(properties.area ?? '')}`,
              rows: [
                ['Risk', properties.risk ? String(properties.risk) : 'not given'],
                ['Status', String(properties.status ?? '')],
              ],
            })
          }
        />
      )}
      <WeatherPoints {...points} />
    </>
  )
}
