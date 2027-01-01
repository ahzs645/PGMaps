import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { type GeoJSONSource, type ImageSource } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { LABEL_ANCHOR, type Basemap } from '../basemaps'
import { treePointLayer } from '../treePointLayer'
import { pointKey } from '../treeInspection'
import type { IsolatedPoint, TreeCrop } from '../treeIsolation'
import { fitComparisonPoints, pickComparisonPoint, projectComparisonPoint } from './pointView'
import { EMPTY_FEATURES } from './data'
import { LidarMap, type LidarPane } from '../LidarMap'
import { Notification } from '@/components/ui/notification'
import { createCameraLink } from '@/components/map/cameraLink'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { cropCloud } from '../carried'

/** Relative centres let cameras stay linked even for two different crown locations. */
export interface ComparisonCamera {
  dx: number
  dy: number
  zoom: number
  bearing: number
  pitch: number
  automatic?: boolean
}
// Flat bounds don't account for the perspective magnification at the near
// edge. Leave enough room to keep that edge in view as the camera tilts.
function paneFrame(m: maplibregl.Map, bounds: NonNullable<Props['bounds']>, pitch: number, maxZoom = 19) {
  const { clientWidth, clientHeight } = m.getContainer()
  const padding = Math.min(20, Math.min(clientWidth, clientHeight) * 0.1)
  const frame = m.cameraForBounds(bounds, { padding, maxZoom, bearing: 0 })
  if (!frame || frame.zoom == null) return { pitch }
  const nearEdge = Math.sin((pitch * Math.PI) / 180) * Math.tan((m.getVerticalFieldOfView() * Math.PI) / 360)
  return { ...frame, pitch, zoom: frame.zoom - Math.log2(1 + nearEdge) }
}
export const createComparisonLink = () => createCameraLink<ComparisonCamera>()
function cameraAt(m: maplibregl.Map, centre: [number, number]): ComparisonCamera {
  const c = m.getCenter()
  return {
    dx: c.lng - centre[0],
    dy: c.lat - centre[1],
    zoom: m.getZoom(),
    bearing: m.getBearing(),
    pitch: m.getPitch(),
  }
}
export function sameCamera(a: ComparisonCamera | null | undefined, b: ComparisonCamera) {
  return (
    !!a &&
    Math.abs(a.dx - b.dx) < 1e-8 &&
    Math.abs(a.dy - b.dy) < 1e-8 &&
    Math.abs(a.zoom - b.zoom) < 1e-5 &&
    Math.abs(a.pitch - b.pitch) < 1e-4 &&
    Math.abs(a.bearing - b.bearing) < 1e-4
  )
}
interface Props {
  children?: React.ReactNode
  pane?: LidarPane
  label: string
  centre: [number, number]
  focusKey: string
  zoom?: number
  bounds?: [number, number, number, number]
  view: 'top' | '3d'
  basemap: Basemap
  crop?: TreeCrop | null
  picked?: IsolatedPoint | null
  onPointPick?: (point: IsolatedPoint) => void
  assignments?: Record<string, string>
  features?: FeatureCollection
  references?: FeatureCollection
  image?: { url: string; coordinates: [number, number][] }
  camera?: ComparisonCamera | null
  liveCamera?: ReturnType<typeof createComparisonLink>
  onCamera?: (camera: ComparisonCamera) => void
  pointSize?: number
  pointColour?: 'height' | 'segment' | 'black'
  overlayOpacity?: number
  onFeaturePick?: (id: string) => void
  onMapClick?: (point: [number, number], map: maplibregl.Map) => void
  drawing?: boolean
  onReferencePick?: (id: string) => void
}
export function ComparisonMap(props: Props) {
  const map = useRef<maplibregl.Map | null>(null),
    latest = useRef(props),
    pointProjection = useRef<Float64Array | null>(null),
    pointRing = useRef<HTMLSpanElement>(null),
    autoFrame = useRef<ComparisonCamera | null>(null),
    fitted = useRef(false),
    applying = useRef(false)
  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    // Counts style loads: a theme or basemap change drops the layers, and the effects add their state again.
    [styleRevision, setStyleRevision] = useState(0)
  const pickable = !!props.onPointPick
  useLayoutEffect(() => {
    latest.current = props
  }, [props])
  /** The comparison's own layers, on the first load and again after every style change. */
  const installLayers = (instance: maplibregl.Map) => {
    const addLayer = (layer: Parameters<maplibregl.Map['addLayer']>[0], before?: string) => {
      if (!instance.getLayer(layer.id)) instance.addLayer(layer, before)
    }
    for (const [id, colour] of [
      ['comparison-output', '#f59e0b'],
      ['comparison-reference', '#06b6d4'],
    ] as const) {
      if (!instance.getSource(id)) instance.addSource(id, { type: 'geojson', data: EMPTY_FEATURES })
      addLayer(
        {
          id: `${id}-fill`,
          type: 'fill',
          source: id,
          paint: {
            'fill-color': ['coalesce', ['get', 'colour'], colour],
            'fill-opacity': id === 'comparison-reference' ? 0 : 0.25,
          },
        },
        LABEL_ANCHOR,
      )
      addLayer(
        {
          id: `${id}-line`,
          type: 'line',
          source: id,
          paint: {
            'line-color': [
              'case',
              ['==', ['get', 'selected'], true],
              '#111827',
              ['coalesce', ['get', 'colour'], colour],
            ],
            'line-width': ['case', ['==', ['get', 'selected'], true], 3, 1.5],
          },
        },
        LABEL_ANCHOR,
      )
      addLayer(
        {
          id: `${id}-tops`,
          type: 'circle',
          source: id,
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              15,
              [
                'case',
                ['==', ['get', 'selected'], true],
                6,
                ['has', 'massRadius'],
                ['*', 0.42, ['number', ['get', 'massRadius'], 3]],
                3,
              ],
              19,
              [
                'case',
                ['==', ['get', 'selected'], true],
                ['max', 6, ['number', ['get', 'massRadius'], 3]],
                ['number', ['get', 'massRadius'], 3],
              ],
            ],
            'circle-opacity': ['case', ['has', 'massRadius'], 0.88, 1],
            'circle-color': ['coalesce', ['get', 'colour'], colour],
            'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 2, ['has', 'massRadius'], 0.55, 1],
            'circle-stroke-color': ['case', ['==', ['get', 'selected'], true], '#f43f5e', '#ffffff'],
          },
        },
        LABEL_ANCHOR,
      )
    }
    setStyleRevision((count) => count + 1)
  }
  const createMap = (instance: maplibregl.Map) => {
    let active = true
    map.current = instance
    instance.on('error', (e) => {
      if (active) setError(e.error?.message ?? 'A map resource failed to load')
    })
    instance.on('load', () => {
      if (!active) return
      instance.on('click', 'comparison-output-fill', (event) => {
        if (latest.current.drawing) return
        const p = event.features?.[0]?.properties
        if (typeof p?.id === 'string' && latest.current.onFeaturePick) {
          latest.current.onFeaturePick(p.id)
          return
        }
        if (p)
          new maplibregl.Popup()
            .setLngLat(event.lngLat)
            .setText(
              `${p.id ?? p.part ?? 'Output'}${typeof p.score === 'number' ? ` · score ${p.score.toFixed(3)}` : ''}`,
            )
            .addTo(instance)
      })
      instance.on('click', 'comparison-output-tops', (event) => {
        if (latest.current.drawing) return
        const p = event.features?.[0]?.properties
        if (typeof p?.id === 'string') latest.current.onFeaturePick?.(p.id)
      })
      instance.on('click', 'comparison-reference-tops', (event) => {
        const p = event.features?.[0]?.properties
        if (typeof p?.id === 'string') latest.current.onReferencePick?.(p.id)
      })
      setReady(true)
    })
    instance.on('click', (event) => {
      const { crop, drawing, onPointPick, onMapClick, pointSize } = latest.current
      if (onPointPick && crop && !drawing && pointProjection.current) {
        const point = pickComparisonPoint(
          crop,
          pointProjection.current,
          instance.getCanvas(),
          event.point,
          pointSize ?? 2,
        )
        if (point) onPointPick(point)
      }
      onMapClick?.([event.lngLat.lng, event.lngLat.lat], instance)
    })
    instance.on('moveend', () => {
      if (applying.current || !fitted.current) return
      const p = latest.current
      p.onCamera?.(cameraAt(instance, p.centre))
    })
    return () => {
      active = false
      fitted.current = false
      map.current = null
    }
  }
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    m.getCanvas().style.cursor = props.drawing || pickable ? 'crosshair' : ''
  }, [ready, props.drawing, pickable])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    ;(m.getSource('comparison-output') as GeoJSONSource).setData(props.features ?? EMPTY_FEATURES)
    ;(m.getSource('comparison-reference') as GeoJSONSource).setData(props.references ?? EMPTY_FEATURES)
    m.setPaintProperty('comparison-output-fill', 'fill-opacity', props.overlayOpacity ?? 0.25)
  }, [ready, styleRevision, props.features, props.references, props.overlayOpacity])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    pointProjection.current = null
    if (m.getLayer('analysis-tree-points')) m.removeLayer('analysis-tree-points')
    if (!props.crop) return
    const layer = treePointLayer(props.crop, {
      colour: props.pointColour ?? (props.assignments ? 'segment' : 'height'),
      assignments: props.assignments,
      pointSize: props.pointSize ?? 2,
      picked: props.picked ? pointKey(props.picked) : null,
    })
    if (pickable) {
      const render = layer.render
      const projection = new Float64Array(16)
      const marker =
        props.picked &&
        maplibregl.MercatorCoordinate.fromLngLat(
          [props.picked.lon, props.picked.lat],
          props.picked.z - props.crop.ground_m,
        )
      layer.render = (gl, args) => {
        render(gl, args)
        const matrix = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
        if (!matrix) return
        projection.set(matrix)
        pointProjection.current = projection
        // Keep an outline over the selected return even when nearer branches obscure it.
        if (marker && pointRing.current) {
          const point = projectComparisonPoint(projection, marker.x, marker.y, marker.z)
          pointRing.current.hidden = !point
          if (point) {
            pointRing.current.style.left = `${point.x * 100}%`
            pointRing.current.style.top = `${point.y * 100}%`
          }
        }
      }
    }
    m.addLayer(layer)
  }, [ready, styleRevision, props.crop, props.assignments, props.pointSize, props.pointColour, props.picked, pickable])
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const id = 'comparison-image'
    if (props.image) {
      const coordinates = props.image.coordinates as [
        [number, number],
        [number, number],
        [number, number],
        [number, number],
      ]
      if (m.getSource(id)) (m.getSource(id) as ImageSource).updateImage({ url: props.image.url, coordinates })
      else {
        m.addSource(id, { type: 'image', url: props.image.url, coordinates })
        m.addLayer(
          { id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } },
          'comparison-output-fill',
        )
      }
    } else if (m.getSource(id)) {
      m.removeLayer(id)
      m.removeSource(id)
    }
  }, [ready, styleRevision, props.image])
  const { bounds, view, pane } = props
  const fitView = pane ? undefined : view
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const { centre, zoom, crop, onPointPick } = latest.current
    const fit = () => {
      const pitch = latest.current.view === '3d' ? 50 : 0
      applying.current = true
      try {
        if (bounds && pane) m.jumpTo(paneFrame(m, bounds, pitch, zoom))
        else if (bounds) {
          m.fitBounds(bounds, {
            padding: 20,
            maxZoom: zoom ?? 19,
            pitch,
            bearing: 0,
            duration: 0,
          })
        } else if (pitch && onPointPick && crop?.points.length) {
          m.jumpTo(fitComparisonPoints(crop, m.getCanvas(), m.getVerticalFieldOfView()))
        } else m.jumpTo({ center: centre, zoom: zoom ?? 19, pitch, bearing: 0 })
      } finally {
        applying.current = false
      }
      fitted.current = true
      autoFrame.current = pane && bounds ? cameraAt(m, centre) : null
    }
    fit()
    if (!pane || !bounds) return
    const resize = () => {
      // Refit only while the user is still looking at the automatic framing.
      if (sameCamera(autoFrame.current, cameraAt(m, centre))) fit()
    }
    m.on('resize', resize)
    return () => {
      m.off('resize', resize)
    }
    // focusKey deliberately owns re-fitting; model/point styling updates retain the user's camera.
  }, [ready, props.focusKey, fitView, bounds, pane])
  const { centre, camera, liveCamera } = props
  useEffect(() => {
    const m = map.current
    if (!ready || !m) return
    const apply = (c: ComparisonCamera) => {
      if (sameCamera(cameraAt(m, centre), c)) return
      autoFrame.current = c.automatic ? c : null
      applying.current = true
      try {
        m.jumpTo({ center: [centre[0] + c.dx, centre[1] + c.dy], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch })
      } finally {
        applying.current = false
      }
    }
    if (!liveCamera) {
      if (camera) apply(camera)
      if (!pane) return
    }
    const peer = liveCamera?.connect(apply)
    const move = (event: maplibregl.MapLibreEvent) => {
      // MapLibre emits move before resize. Don't overwrite a sibling's new
      // automatic fit with this pane's previous one during layout changes.
      if (!fitted.current || applying.current) return
      const current = cameraAt(m, centre)
      if (sameCamera(autoFrame.current, current)) return
      current.automatic = 'autoFit' in event && event.autoFit === true
      autoFrame.current = current.automatic ? current : null
      peer?.move(current)
    }
    m.on('move', move)
    return () => {
      m.off('move', move)
      peer?.disconnect()
    }
  }, [ready, camera, centre, liveCamera, pane])
  // Only the driving pane animates. The link mirrors each intermediate camera
  // immediately, so peers never interrupt one another with competing eases.
  const previousView = useRef(view)
  useEffect(() => {
    const changed = previousView.current !== view
    previousView.current = view
    const m = map.current
    if (!changed || !pane || !ready || !m || (pane === 'secondary' && liveCamera)) return
    const pitch = view === '3d' ? 50 : 0
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650
    if (bounds && sameCamera(autoFrame.current, cameraAt(m, centre))) {
      m.easeTo({ ...paneFrame(m, bounds, pitch, latest.current.zoom), duration }, { autoFit: true })
    } else m.easeTo({ pitch, duration })
  }, [ready, pane, view, centre, bounds, liveCamera])
  return (
    <div
      className={
        props.pane
          ? 'relative h-full min-h-0 w-full [--map-mobile-toolbar-height:0px] [--map-mobile-sheet-visible-height:0px] [--map-safe-bottom-offset:0px] [&:has(.maplibregl-compact-show)_[data-pane-scale]]:invisible [&:has(.maplibregl-compact-show)_[data-map-legend-panel]]:invisible [&:has(.maplibregl-compact-show)_.pgmaps-map-status-ctrl]:invisible'
          : 'relative h-full min-h-0 w-full'
      }
    >
      <LidarMap
        pane={props.pane}
        label={props.label}
        basemap={props.basemap}
        onStyleReady={installLayers}
        center={props.centre}
        zoom={props.zoom ?? 19}
        pitch={props.view === '3d' ? 50 : 0}
        onMapCreate={createMap}
        onCreateError={(e) => setError(`Map unavailable: ${String(e)}`)}
      >
        <CarriedWithMap
          give={() => ({
            names: Object.fromEntries(
              ['fill', 'line', 'tops'].flatMap((part) => [
                [`comparison-output-${part}`, props.label],
                [`comparison-reference-${part}`, 'Outlines'],
              ]),
            ),
            clouds: props.crop
              ? [
                  cropCloud(props.crop, 'analysis-tree-points', false, {
                    colour: props.pointColour ?? (props.assignments ? 'segment' : 'height'),
                    assignments: props.assignments,
                    pointSize: props.pointSize ?? 2,
                    picked: props.picked ? pointKey(props.picked) : null,
                  }),
                ]
              : [],
          })}
        />
        {props.children}
      </LidarMap>
      {pickable && props.picked && (
        <span
          ref={pointRing}
          aria-hidden
          hidden
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-600 ring-1 ring-white"
        />
      )}
      {error && (
        <Notification
          tone="error"
          title={props.label}
          message={error}
          dismissLabel="Dismiss map error"
          onDismiss={() => setError('')}
        />
      )}
    </div>
  )
}
