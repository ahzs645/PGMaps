import { LidarMap, pointCloudFrame } from '../LidarMap'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { LidarControl } from 'maplibre-gl-lidar'
import 'maplibre-gl/dist/maplibre-gl.css'
import 'maplibre-gl-lidar/style.css'
import type { Basemap } from '../basemaps'
import { useLidarTerrain3dOn } from '../lidarFrame'
import { rasterPreview, rasterValue } from './raster'
import { GROUND_CLASSES } from '@/lib/lidar/groundClasses'
import { featureName } from './vector'
import { hideNativeLoadSection } from './las'
import { loadPointSource, POINT_BUDGET } from './pointSource'
import { unionBounds, type MapView } from './coordinates'
import { errorText, type ImportedLayer, type ImportSession } from './types'
import { DEFAULT_LOCALE } from '@/lib/format'
import { carryWithMap } from '@/lib/mapHtml/carried'
import { controlCanvas, controlClouds, importedGrid } from '../carried'
import { Notification } from '@/components/ui/notification'
import { MapFillLayer } from '@/components/ui/map-layers'
import { orderControlStreaming } from '../pointStreamingOrder'
import type { RegionView } from '../state/web/regional'
import type { SurveyReview } from '../survey'
const EMPTY = { type: 'FeatureCollection' as const, features: [] }
const colour = (value: string) => {
  let hash = 0
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0
  return 'hsl(' + (Math.abs(hash) % 360) + ',70%,48%)'
}
interface Props {
  session: ImportSession
  region: RegionView | null
  fitRegion: number
  onBlock: (id: string) => void
  onBlockReady: () => void
  onRegionVisible: (visible: boolean) => void
  basemap: Basemap
  fit: number
  selected: string
  feature: number | null
  view3d: boolean
  onPick: (layer: string, index: number) => void
  onSample: (text: string) => void
  onPointStatus: (text: string, failed?: boolean) => void
  onPointSurvey?: (id: string, survey: SurveyReview) => void
  /** The ground the map shows from above, after each move. Pitch does not change it. */
  onView?: (view: MapView) => void
}
/** Metres per pixel at a latitude and zoom, for 512-pixel tiles. */
const metresPerPixel = (lat: number, zoom: number) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (zoom + 9)
function mapView(map: MapLibreMap): MapView {
  const center = map.getCenter(),
    canvas = map.getCanvas(),
    scale = metresPerPixel(center.lat, map.getZoom())
  return {
    center: [center.lng, center.lat],
    width: (canvas.clientWidth || canvas.width) * scale,
    height: (canvas.clientHeight || canvas.height) * scale,
  }
}
export function ImportMap(props: Props) {
  const map = useRef<MapLibreMap | null>(null),
    latest = useRef(props),
    installed = useRef(new Map<string, ImportedLayer>())
  const pointControl = useRef<LidarControl | null>(null)
  const pointId = props.session.point?.id
  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    // Counts style loads: a theme or basemap change drops the layers, and the effects add them again.
    [styleRevision, setStyleRevision] = useState(0)
  // On 3D terrain an imported cloud stands at its own elevations; flat, GeoLibre lowers it.
  const onTerrain = useLidarTerrain3dOn()
  const terrainRef = useRef(onTerrain)
  useLayoutEffect(() => {
    latest.current = props
    terrainRef.current = onTerrain
  })
  useEffect(() => {
    const control = pointControl.current
    if (!ready || !control) return
    if (onTerrain) control.setZOffsetEnabled(false)
    else if (!control.getState().zOffsetEnabled) {
      const base = control.getState().zOffsetBase
      control.setZOffsetEnabled(true)
      if (base !== undefined) control.setZOffset(-base)
    }
  }, [ready, onTerrain, pointId])
  /** The selection layers, on the first load and again after every style change. */
  const installLayers = (instance: MapLibreMap) => {
    const addLayer = (layer: Parameters<MapLibreMap['addLayer']>[0]) => {
      if (!instance.getLayer(layer.id)) instance.addLayer(layer)
    }
    if (!instance.getSource('import-selected')) instance.addSource('import-selected', { type: 'geojson', data: EMPTY })
    addLayer({
      id: 'import-selected-fill',
      type: 'fill',
      source: 'import-selected',
      filter: ['==', '$type', 'Polygon'],
      paint: { 'fill-color': '#ef4444', 'fill-opacity': 0.2 },
    })
    addLayer({
      id: 'import-selected-line',
      type: 'line',
      source: 'import-selected',
      paint: { 'line-color': '#ef4444', 'line-width': 3 },
    })
    addLayer({
      id: 'import-selected-point',
      type: 'circle',
      source: 'import-selected',
      filter: ['==', '$type', 'Point'],
      paint: {
        'circle-radius': 8,
        'circle-color': '#ef4444',
        'circle-opacity': 0.4,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2,
      },
    })
    setStyleRevision((count) => count + 1)
  }
  const createMap = (instance: MapLibreMap) => {
    const installedLayers = installed.current
    let active = true
    map.current = instance
    instance.on('error', (e) => {
      if (active) setError(e.error?.message ?? 'Map resource unavailable')
    })
    instance.on('moveend', () => {
      if (active) latest.current.onView?.(mapView(instance))
    })
    instance.on('load', () => {
      if (!active) return
      latest.current.onView?.(mapView(instance))
      setReady(true)
    })
    instance.on('click', (event) => {
      const layers = latest.current.session.layers
        .filter((l) => l.visible && l.kind === 'vector')
        .flatMap((l) => ['-point', '-fill', '-line'].map((suffix) => 'import-' + l.id + suffix))
        .filter((id) => !!instance.getLayer(id))
      const hit = layers.length ? instance.queryRenderedFeatures(event.point, { layers })[0] : undefined
      if (hit) latest.current.onPick(String(hit.properties?._pg_layer), Number(hit.properties?._pg_index))
      else {
        const l = latest.current.session.layers.find((l) => l.id === latest.current.selected)
        if (l?.kind === 'raster' && l.visible) {
          const value = rasterValue(l, event.lngLat.lng, event.lngLat.lat)
          const reading =
            value === null
              ? 'NoData / outside extent'
              : l.lidarProduct === 'confidence'
                ? GROUND_CLASSES[value - 1] + ' ground (' + value + ')'
                : String(value)
          latest.current.onSample(l.name + ': ' + reading + ' · native cell value')
        }
      }
    })
    const release = carryWithMap(instance, () => ({
      canvases: [controlCanvas(pointControl.current)],
      grids: latest.current.session.layers.flatMap((layer) => (layer.kind === 'raster' ? [importedGrid(layer)] : [])),
      clouds: controlClouds(
        pointControl.current,
        latest.current.session.point?.name.replace(/\.(copc\.)?la[sz]$/i, ''),
      ),
    }))
    return () => {
      active = false
      release()
      map.current = null
      installedLayers.clear()
    }
  }
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    try {
      for (const id of installed.current.keys())
        if (!props.session.layers.some((l) => l.id === id)) {
          for (const suffix of ['-point', '-fill', '-line', '-raster']) {
            const key = 'import-' + id + suffix
            if (m.getLayer(key)) m.removeLayer(key)
          }
          if (m.getSource('import-' + id)) m.removeSource('import-' + id)
          installed.current.delete(id)
        }
      for (const layer of props.session.layers) {
        const id = 'import-' + layer.id
        if (!m.getSource(id)) {
          if (layer.kind === 'raster') {
            const image = rasterPreview(layer)
            m.addSource(id, {
              type: 'image',
              url: image.url,
              coordinates: image.coordinates as [
                [number, number],
                [number, number],
                [number, number],
                [number, number],
              ],
            })
            const before = props.session.layers.find(
              (l) => l.kind === 'vector' && m.getLayer('import-' + l.id + '-fill'),
            )
            m.addLayer(
              {
                id: id + '-raster',
                type: 'raster',
                source: id,
                paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
              },
              before ? 'import-' + before.id + '-fill' : 'import-selected-fill',
            )
          } else {
            const data = {
              ...layer.data,
              features: layer.data.features.map((f, i) => ({
                ...f,
                id: i,
                properties: {
                  ...f.properties,
                  _pg_index: i,
                  _pg_layer: layer.id,
                  _pg_colour: colour(layer.source.sha256 + ':' + featureName(f, i)),
                },
              })),
            }
            m.addSource(id, { type: 'geojson', data })
            m.addLayer(
              {
                id: id + '-fill',
                type: 'fill',
                source: id,
                filter: ['==', '$type', 'Polygon'],
                paint: { 'fill-color': ['get', '_pg_colour'], 'fill-opacity': 0.4 },
              },
              'import-selected-fill',
            )
            m.addLayer(
              {
                id: id + '-line',
                type: 'line',
                source: id,
                filter: ['!=', '$type', 'Point'],
                paint: { 'line-color': ['get', '_pg_colour'], 'line-width': 1.5 },
              },
              'import-selected-fill',
            )
            m.addLayer(
              {
                id: id + '-point',
                type: 'circle',
                source: id,
                filter: ['==', '$type', 'Point'],
                paint: {
                  'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 18, 5],
                  'circle-color': ['get', '_pg_colour'],
                  'circle-stroke-color': '#fff',
                  'circle-stroke-width': 0.5,
                },
              },
              'import-selected-fill',
            )
          }
          installed.current.set(layer.id, layer)
        }
        for (const suffix of ['-point', '-fill', '-line', '-raster'])
          if (m.getLayer(id + suffix)) {
            m.setLayoutProperty(id + suffix, 'visibility', layer.visible ? 'visible' : 'none')
            m.setPaintProperty(
              id + suffix,
              suffix === '-point'
                ? 'circle-opacity'
                : suffix === '-fill'
                  ? 'fill-opacity'
                  : suffix === '-line'
                    ? 'line-opacity'
                    : 'raster-opacity',
              layer.opacity,
            )
          }
      }
    } catch (e) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- A layer MapLibre rejected; report it rather than throw.
      setError(errorText(e))
    }
  }, [ready, styleRevision, props.session.layers])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    // Fit only when asked (props.fit changes), using the layers current at that moment.
    const bounds = unionBounds(latest.current.session.layers.filter((l) => l.visible).map((l) => l.bounds))
    if (bounds) m.fitBounds(bounds, { padding: 45, maxZoom: 20, duration: 0 })
  }, [ready, props.fit])
  const extent = props.region?.region.extent
  useEffect(() => {
    const m = map.current
    if (!ready || !m || !extent) return
    m.fitBounds(extent, { padding: 48, maxZoom: 18, duration: 0 })
  }, [ready, extent, props.fitRegion])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const l = props.session.layers.find((l) => l.id === props.selected)
    const f = l?.kind === 'vector' && l.visible && props.feature !== null ? l.data.features[props.feature] : null
    ;(m.getSource('import-selected') as GeoJSONSource).setData(f ? { type: 'FeatureCollection', features: [f] } : EMPTY)
  }, [ready, styleRevision, props.selected, props.feature, props.session.layers])
  useEffect(() => {
    if (ready && map.current) map.current.easeTo({ pitch: props.view3d ? 60 : 0, duration: 0 })
  }, [ready, props.view3d])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    let active = true
    const control = new LidarControl({
      title: 'GeoLibre · imported LiDAR',
      collapsed: true,
      panelWidth: 290,
      maxHeight: 440,
      closeOnOutsideClick: false,
      autoZoom: true,
      autoZOffset: true,
      pickable: true,
      pointBudget: POINT_BUDGET,
      streamingPointBudget: POINT_BUDGET,
      restoreFromUrl: false,
      shareUrl: false,
    })
    m.addControl(control, 'top-left')
    hideNativeLoadSection(m.getContainer())
    pointControl.current = control
    // Reveal the map only on the first returns, so subsequent progress cannot close a reopened phone sheet.
    const point = latest.current.session.point
    let revealBlock = !!point?.regionalBlock
    const reads = new AbortController()
    control.on('statechange', () => orderControlStreaming(control))
    control.on('loaderror', (event) => {
      if (!active || reads.signal.aborted) return
      if (point?.kind === 'copc') {
        // A failed hierarchy page or node leaves a partial cloud. Cancel the other reads
        // and drop the incomplete point buffers before reporting the failure.
        reads.abort()
        control.stopStreaming()
      }
      latest.current.onPointStatus(errorText(event.error ?? 'Point-cloud load failed'), true)
    })
    // GeoLibre can clear its count between requests before the next queue appears.
    // Keep the previous count labelled as history, scoped to this source only.
    let lastCount = 0
    control.on('streamingprogress', () => {
      const progress = control.getStreamingProgress()
      if (!active || reads.signal.aborted || !progress) return
      if (progress.loadedPoints > 0) {
        if (revealBlock) {
          revealBlock = false
          latest.current.onBlockReady()
        }
        lastCount = progress.loadedPoints
        latest.current.onPointStatus(
          lastCount.toLocaleString(DEFAULT_LOCALE) + ' loaded points · streaming budget 750,000',
        )
        return
      }
      const status =
        progress.isLoading || progress.queueSize > 0
          ? 'Loading points for this view…'
          : 'No points reported for this view yet'
      latest.current.onPointStatus(
        lastCount ? `${status} · previous load ${lastCount.toLocaleString(DEFAULT_LOCALE)} points` : status,
      )
    })
    control.on('load', () => {
      // GeoLibre lowers each cloud it loads; on terrain it keeps its own elevations.
      if (active && terrainRef.current) control.setZOffsetEnabled(false)
    })
    control.on('pointclick', (event) => {
      if (active && event.point)
        latest.current.onPointStatus('Picked point: ' + JSON.stringify(event.point).slice(0, 1800))
    })
    // Reload only when the point source identity changes, not on every session update.
    latest.current.onPointStatus(
      point
        ? 'Loading ' + point.name + '…'
        : 'Choose a point cloud or the BC sample stream. GeoLibre styling and cross-sections are in the map control.',
    )
    if (point)
      loadPointSource(control, point, reads.signal, {
        onSurvey: (survey) => {
          if (active && !reads.signal.aborted) latest.current.onPointSurvey?.(point.id, survey)
        },
      })
        .then((info) => {
          if (active && !reads.signal.aborted) {
            const fields = Object.keys(control.getPointCloudData(info.id)?.extraAttributes ?? {})
            latest.current.onPointStatus(
              info.name +
                ' · ' +
                info.pointCount.toLocaleString(DEFAULT_LOCALE) +
                ' points · other fields: ' +
                (fields.join(', ') || 'none reported'),
            )
          }
        })
        .catch((e) => {
          if (active && !reads.signal.aborted) latest.current.onPointStatus(errorText(e), true)
        })
    return () => {
      active = false
      reads.abort()
      pointControl.current = null
      m.removeControl(control)
    }
  }, [ready, pointId])
  return (
    // GeoLibre positions its floating panel below this native control. Keep the toggle clear of the phone header.
    <div
      className="relative h-full min-h-0 [&_.maplibregl-ctrl-top-left]:top-[var(--map-mobile-toolbar-height,0px)] [&_.lidar-control-toggle]:size-11"
      aria-label="Imported data map"
    >
      <LidarMap
        basemap={props.basemap}
        overlays={
          props.region
            ? [
                {
                  id: 'copc-index',
                  label: 'Regional COPC blocks',
                  checked: props.region.visible,
                  onCheckedChange: props.onRegionVisible,
                },
              ]
            : undefined
        }
        onStyleReady={installLayers}
        center={[-122.812, 53.894]}
        zoom={13}
        saveImage
        imageOverlays={() => pointCloudFrame(pointControl.current)}
        onMapCreate={createMap}
        onCreateError={(e) => setError(errorText(e))}
      >
        {props.region && (
          <MapFillLayer
            data={props.region.region.grid}
            visible={props.region.visible}
            selectedId={props.region.selected}
            idProperty="id"
            fillColor={['case', ['get', 'available'], '#078879', '#787c80']}
            fillOpacity={0.14}
            lineColor={['case', ['get', 'available'], '#006b62', '#616971']}
            lineWidth={1.5}
            lineOpacity={0.9}
            selectionColor="#dc6817"
            selectionWidth={3}
            hoverFillOpacity={0.26}
            onFeatureClick={props.onBlock}
          />
        )}
      </LidarMap>
      {error && (
        <Notification
          id="lidar-import-map-error"
          tone="error"
          title="Imported data map"
          message={error}
          dismissLabel="Dismiss map error"
          onDismiss={() => setError('')}
        />
      )}
    </div>
  )
}
