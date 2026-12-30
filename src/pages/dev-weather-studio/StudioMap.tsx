import { useEffect, useRef, useState, useSyncExternalStore, useCallback } from 'react'
import { type Map as MapLibre, MapMouseEvent } from 'maplibre-gl'
import { LocateFixed, Mountain, Navigation } from 'lucide-react'
import { Map, MapControls, MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Button } from '@/components/ui/button'
import { MapLegendPanel } from '@/components/ui/map-panels'
import { addGeography, applyBaseOptions, applyMapScheme, weatherStyle, type BaseOptions } from './basemap'
import { CAMS_FIELDS, type SmokeFrame } from './air/cams'
import { sampleField, sampleWind, windSpeedKmh } from './forecast/sample'
import type { ForecastBounds, ForecastFrame } from './forecast/types'
import type { MiltonWindFrame } from './forecast/milton'
import type { FieldLegend, FieldSettings } from './fields/scales'
import { ImageryLegend, type ImageryLayer } from './imagery'
import type { WeatherPoint } from './inspector/locations'
import { sampleRadarColumn, velocityStatus, type RadarVolume } from './radar-volume'
import { usePictureLight } from './picture'
import { pacific, overlaps, type Camera } from './studio'

export function showArea(map: MapLibre | null, bounds: ForecastBounds, maxZoom = 12, duration = 500) {
  map?.fitBounds(
    [
      [bounds.west, bounds.south],
      [bounds.east, bounds.north],
    ],
    { padding: 32, duration, maxZoom, pitch: 0, bearing: 0 },
  )
}

export function visibleBounds(map: MapLibre): ForecastBounds {
  const bounds = map.getBounds()
  return { west: bounds.getWest(), east: bounds.getEast(), north: bounds.getNorth(), south: bounds.getSouth() }
}

/** Fill the initial view with the forecast domain on portrait and ultrawide screens. */
function startingView(map: MapLibre, camera: Camera) {
  if (camera.center !== pacific.center) return camera
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  return { center: camera.center, zoom: Math.max(3.8, Math.log2((Math.max(w / 35, h / 34) * 360) / 512)) }
}

export function flyTo(map: MapLibre | null, camera: Camera, duration = 520) {
  if (!map) return
  if (camera.bounds) showArea(map, camera.bounds, 12, duration)
  else map.easeTo({ pitch: 0, bearing: 0, ...startingView(map, camera), duration })
}

type MapOptions = {
  camera: Camera
  base: BaseOptions
  point: WeatherPoint | null
  avoidMarkers: boolean
  onReady: (instance: MapLibre | null) => void
  onSelect: (point: WeatherPoint) => void
  onHome: () => void
  onTerrain: () => void
  onStorm: () => void
  presenting: boolean
  visible: boolean
  legend: FieldLegend | null
  secondaryLegend?: FieldLegend | null
  frame: ForecastFrame | MiltonWindFrame | null
  imagery?: ImageryLayer
  velocity: boolean
  volume: RadarVolume | null
  smoke: SmokeFrame | null
  fields: FieldSettings
}

function MapContents({
  camera,
  base,
  point,
  avoidMarkers,
  onReady,
  onSelect,
  onHome,
  onTerrain,
  presenting,
  visible,
  legend,
  secondaryLegend,
  frame,
  imagery,
  volume,
  velocity,
  smoke,
  fields,
}: MapOptions) {
  const { map, isLoaded } = useMap()
  const [failure, setError] = useState<{ message: string; options?: BaseOptions }>()
  const mapError = (failure?.options ? failure.options === base : base.style === 'atlas') ? failure?.message : undefined
  const [initial] = useState(camera)
  const light = usePictureLight()
  useEffect(() => {
    if (map && isLoaded) applyMapScheme(map, light)
  }, [map, isLoaded, light])
  useEffect(() => {
    if (!isLoaded || !map) return
    const controller = new AbortController()
    if (initial.bounds) showArea(map, initial.bounds, 12, 0)
    else map.jumpTo(startingView(map, initial))
    onReady(map)
    addGeography(map, controller.signal).catch(() => {
      if (!controller.signal.aborted)
        setError({ message: 'Offline geography could not load. Try the street or satellite map.' })
    })
    return () => {
      controller.abort()
      onReady(null)
    }
  }, [map, isLoaded, onReady, initial])
  useEffect(() => {
    if (!map || !isLoaded) return
    applyBaseOptions(map, base)
    map.setLayoutProperty('studio-cities', 'text-offset', avoidMarkers ? [0, -1.45] : [0, 0])
    const error = (event: object) => {
      const sourceId = 'sourceId' in event ? event.sourceId : undefined
      // Tile errors can arrive after the user has changed basemaps.
      if (sourceId === 'studio-dem' && base.terrain)
        setError({ options: base, message: 'Some elevation tiles are unavailable.' })
      if (base.style !== 'atlas' && sourceId === 'studio-' + base.style)
        setError({ options: base, message: 'Some map tiles are unavailable. Try the Atlas basemap.' })
    }
    map.on('error', error)
    return () => {
      map.off('error', error)
    }
  }, [map, isLoaded, base, avoidMarkers])
  useEffect(() => {
    if (!map || !isLoaded || !visible) return
    const handle = requestAnimationFrame(() => map.resize())
    return () => cancelAnimationFrame(handle)
  }, [map, isLoaded, visible])
  useEffect(() => {
    if (!map || !isLoaded || !visible || presenting) return
    let active = true
    function click(event: MapMouseEvent) {
      // Station and hazard layers consume their own clicks.
      queueMicrotask(() => {
        if (active && !event.defaultPrevented && !event.originalEvent.defaultPrevented) {
          const { lng, lat } = event.lngLat.wrap()
          onSelect({ lng, lat })
        }
      })
    }
    const canvas = map.getCanvas()
    const inspectCentre = (event: KeyboardEvent) => {
      if (
        event.key !== 'Enter' ||
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return
      event.preventDefault()
      const { left, top, width, height } = canvas.getBoundingClientRect()
      // Go through the same station → hazard → point picking order as a pointer.
      const original = new MouseEvent('click', { clientX: left + width / 2, clientY: top + height / 2 })
      map.fire(new MapMouseEvent('click', map, original))
    }
    canvas.addEventListener('keydown', inspectCentre)
    map.on('click', click)
    return () => {
      canvas.removeEventListener('keydown', inspectCentre)
      active = false
      map.off('click', click)
    }
  }, [map, isLoaded, onSelect, presenting, visible])
  if (!map || !isLoaded || !visible || presenting) return null
  return (
    <>
      <MapControls position="top-right" showCompass showZoom className="ws-map-zoom" />
      <div className="ws-map-tools">
        <Button
          className="ws-control"
          variant="secondary"
          size="icon"
          title="Fit active layer"
          aria-label="Fit active layer"
          onClick={onHome}
        >
          <LocateFixed />
        </Button>
        <Button
          className="ws-control"
          variant="secondary"
          size="icon"
          title="3D terrain"
          aria-label="3D terrain"
          aria-pressed={base.terrain}
          onClick={onTerrain}
        >
          <Mountain />
        </Button>
      </div>
      {point && (
        <MapMarker longitude={point.lng} latitude={point.lat} anchor="center">
          <MarkerContent>
            <span aria-label="Selected location" className="ws-point" />
          </MarkerContent>
        </MapMarker>
      )}
      <MapReadout
        map={map}
        point={point}
        imagery={imagery}
        legend={legend}
        secondaryLegend={secondaryLegend}
        frame={frame}
        volume={volume}
        velocity={velocity}
        smoke={smoke}
        fields={fields}
      />
      {!mapError && !imagery && <Coverage map={map} volume={volume} frame={frame} smoke={smoke} />}
      {mapError && (
        <button className="ws-map-error" aria-label={mapError + ' Dismiss'} onClick={() => setError(undefined)}>
          {mapError} ×
        </button>
      )}
    </>
  )
}

export function StudioMap(props: MapOptions) {
  const light = usePictureLight()
  // One style under both names: a new one would drop the weather layers, so MapContents recolours it.
  const [styles] = useState(() => {
    const style = weatherStyle(light)
    return { light: style, dark: style }
  })
  const [attempt, retry] = useState(0)
  const fallback = (
    <div
      role="alert"
      className="mx-auto flex h-full max-w-md flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <strong className="text-base">Map unavailable</strong>
      <p className="text-muted-foreground">
        The weather map needs WebGL 2. Check browser graphics acceleration or open the storm viewer, which also supports
        software rendering.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" onClick={() => retry((n) => n + 1)}>
          Retry map
        </Button>
        <Button variant="secondary" size="sm" onClick={props.onStorm}>
          View storm
        </Button>
      </div>
    </div>
  )
  return (
    <ErrorBoundary fallback={fallback} key={attempt}>
      <Map
        theme={light ? 'light' : 'dark'}
        styles={styles}
        controls={null}
        showLoadingOverlay={false}
        center={props.camera.center}
        zoom={props.camera.zoom}
        renderWorldCopies
        maxPitch={76}
        minZoom={0.6}
        maxZoom={17}
        canvasContextAttributes={{ preserveDrawingBuffer: true }}
      >
        <MapContents {...props} />
      </Map>
    </ErrorBoundary>
  )
}

function Coverage({ map, volume, frame, smoke }: { map: MapLibre } & Pick<MapOptions, 'volume' | 'frame' | 'smoke'>) {
  const bounds = volume
    ? { west: volume.bounds[0], south: volume.bounds[1], east: volume.bounds[2], north: volume.bounds[3] }
    : (smoke?.grid ?? frame?.grid)
  const subscribe = useCallback(
    (listener: () => void) => {
      map.on('moveend', listener)
      return () => {
        map.off('moveend', listener)
      }
    },
    [map],
  )
  const outside = useSyncExternalStore(subscribe, () => !!bounds && !overlaps(visibleBounds(map), bounds))
  if (!bounds || !outside) return null
  return (
    <button type="button" className="ws-map-error flex gap-2 items-center" onClick={() => showArea(map, bounds)}>
      <LocateFixed size={14} />{' '}
      {volume ? 'Radar scan' : smoke ? CAMS_FIELDS[smoke.field ?? 'pm25'].label + ' grid' : 'Forecast'} outside view ·
      Fit area
    </button>
  )
}

function ScaleHeading({ legend, probe }: { legend: FieldLegend; probe: number }) {
  return (
    <span className="flex flex-wrap items-center justify-between gap-x-2 whitespace-normal text-xs font-semibold">
      <span>{legend.label}</span>
      {Number.isFinite(probe) ? (
        <span className="whitespace-nowrap text-primary tabular-nums">
          {Number(probe.toFixed(legend.decimals ?? 1))} {legend.unit}
        </span>
      ) : (
        <span className="whitespace-nowrap text-muted-foreground">{legend.unit}</span>
      )}
    </span>
  )
}

function ScaleRamp({ legend }: { legend: FieldLegend }) {
  return (
    <div className="ws-ramp" role="group" aria-label={legend.label + ' · ' + legend.unit}>
      <div style={{ background: legend.gradient }} />
      {legend.ticks.map((tick) => (
        <span key={tick.value} style={{ left: tick.position + '%' }}>
          {tick.value}
        </span>
      ))}
    </div>
  )
}

export function MapReadout({
  map,
  point,
  legend,
  secondaryLegend,
  frame,
  imagery,
  volume,
  velocity,
  smoke,
  fields,
}: { map: MapLibre } & Pick<
  MapOptions,
  'point' | 'legend' | 'secondaryLegend' | 'imagery' | 'frame' | 'volume' | 'velocity' | 'smoke' | 'fields'
>) {
  const [hover, setPointer] = useState<WeatherPoint | null>(null)
  const pointer = hover ?? point
  const pending = useRef(0)
  useEffect(() => {
    function move(event: MapMouseEvent) {
      const { lat, lng } = event.lngLat.wrap()
      cancelAnimationFrame(pending.current)
      pending.current = requestAnimationFrame(() => setPointer({ lat, lng }))
    }
    function clear() {
      cancelAnimationFrame(pending.current)
      setPointer(null)
    }
    map.on('mousemove', move)
    map.on('mouseout', clear)
    map.on('movestart', clear)
    return () => {
      cancelAnimationFrame(pending.current)
      map.off('mousemove', move)
      map.off('mouseout', clear)
      map.off('movestart', clear)
    }
  }, [map])
  const imageKey =
    imagery && (imagery.legendUrl || imagery.id === 'smoke') ? <ImageryLegend layer={imagery} key={imagery.id} /> : null
  function fieldValue() {
    if (!pointer || !frame) return NaN
    const { lng, lat } = pointer
    if ('convergence' in frame) return sampleField(frame.grid, frame.convergence, lng, lat)
    if (fields.scalar === 'wind') {
      const wind = sampleWind(frame, lng, lat)
      return wind ? windSpeedKmh(wind.u, wind.v) : NaN
    }
    return fields.scalar === 'none' ? NaN : sampleField(frame.grid, frame.fields[fields.scalar], lng, lat)
  }
  const probe = !pointer
    ? NaN
    : volume
      ? sampleRadarColumn(volume, pointer.lng, pointer.lat, velocity)
      : smoke
        ? sampleField(smoke.grid, smoke.values, pointer.lng, pointer.lat)
        : fieldValue()
  const secondary = secondaryLegend && <ScaleHeading legend={secondaryLegend} probe={fieldValue()} />
  return (
    <>
      {legend && (
        <MapLegendPanel
          collapsible
          defaultCollapsed="mobile"
          className="ws-legend group/legend"
          title={
            <>
              <ScaleHeading legend={legend} probe={probe} />
              {secondary && <span className="mt-1 hidden group-data-[collapsed]/legend:block">{secondary}</span>}
            </>
          }
          actions={
            !Number.isFinite(probe) && velocity && volume && pointer
              ? velocityStatus(volume, pointer.lng, pointer.lat)
              : null
          }
        >
          <ScaleRamp legend={legend} />
          {secondaryLegend && (
            <div className="mt-2 space-y-1.5 border-t border-border pt-2">
              {secondary}
              <ScaleRamp legend={secondaryLegend} />
            </div>
          )}
          {imageKey && (
            <div className="mt-2 space-y-1">
              <p className="text-xs">{imagery?.label}</p>
              {imageKey}
            </div>
          )}
        </MapLegendPanel>
      )}
      {!legend && imageKey && imagery && (
        <MapLegendPanel className="ws-legend" title={imagery.label} collapsible defaultCollapsed="mobile">
          {imageKey}
        </MapLegendPanel>
      )}
      {pointer && (
        <div className="ws-position">
          <Navigation aria-hidden="true" size={12} />
          {Math.abs(pointer.lat).toFixed(2)}°{pointer.lat >= 0 ? 'N' : 'S'}&nbsp; {Math.abs(pointer.lng).toFixed(2)}°
          {pointer.lng >= 0 ? 'E' : 'W'}
        </div>
      )}
    </>
  )
}
