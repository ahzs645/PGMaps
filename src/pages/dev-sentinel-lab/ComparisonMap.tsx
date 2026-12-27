import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent, StyleSpecification } from 'maplibre-gl'
import { LocateFixed, X } from 'lucide-react'
import { MapControlButton } from '@/components/ui/map-control-button'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapPopup, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapGeoJsonLayer, MapImageLayer } from '@/components/ui/map-layers'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { MapSwipe } from '@/components/ui/map-swipe'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { KeyValueRows, LegendItem, MapLegendPanel, MapOverlay } from '@/components/ui/map-panels'
import { MapSketchLayers, useMapSketch } from '@/components/ui/map-sketch'
import { withBase } from '@/lib/dataUrl'
import { MirrorCamera } from '../dev-data/MapBehaviors'
import {
  coordinates,
  corners,
  full,
  methods,
  position,
  rectangle,
  subdivision,
  type Point,
  type Result,
  type Selection,
  type Study,
} from './analysis'
import { legend, paint, photos, type View } from './paint'
import { credit, earlier, later, site } from './study'
import { folder } from './state/web'

const background: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#233036' } }],
}
const styles = { light: background, dark: background }
const context = corners(site.west - 3000, site.north + 2000, 10000, 6000)
const camera = { styles, pitchWithRotate: false, dragRotate: false, maxPitch: 0, minZoom: 12.5, maxZoom: 18 }
type Loaded = Study & { pictures: Record<string, HTMLImageElement> }
interface Props {
  study: Loaded
  result: Result
  view: View
  year: string
  drawing: boolean
  endDraw: (area?: Selection) => void
  onReady: (map: MapRef | null) => void
}
function outline(side: Study['side'], area: Selection): GeoJSON.FeatureCollection {
  const ring = coordinates(side, area)
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]].reverse()] } },
    ],
  }
}
/** Start over the settlement or the western slope. The dim surround remains visible outside the study square. */
function resetView(map: MapRef | null, center: Point) {
  if (!map) return
  map.jumpTo({
    center,
    zoom: Math.max(
      13.4,
      Math.log2(50000 * Math.min(map.getContainer().clientWidth / 1690, map.getContainer().clientHeight / 1260)),
    ),
  })
}
export function fit(map: MapRef | null, side: Study['side'], area: Selection) {
  if (!map) return
  const ring = coordinates(side, area)
  const xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1])
  map.fitBounds(
    [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ],
    { padding: 55, maxZoom: 18, duration: 0 },
  )
}
function Pixel({ study, result, pin, close }: { study: Study; result: Result; pin: Point; close: () => void }) {
  const p = position(study.side, pin)
  if (!p) return null
  const index = (scale: number) => Math.floor(p[1] * scale) * 200 * scale + Math.floor(p[0] * scale)
  const value = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : 'No data')
  const title = result.metric + ' at this point'
  const subtitle = pin[1].toFixed(5) + '° N, ' + Math.abs(pin[0]).toFixed(5) + '° W'
  const rows = [
    { label: 'Original · 10 m', value: value(study.scene[study.metric][index(1)]) },
    { label: methods[study.method], value: value(study.candidate[index(subdivision(study.method))]) },
    study.metric === 'dNBR' &&
      study.scene.water[index(1)] === 1 && { label: 'Water on both dates', value: result.exclude ? 'Excluded' : 'Yes' },
  ]
  return (
    <ResponsiveFeatureDetail
      popup={
        <MapPopup longitude={pin[0]} latitude={pin[1]} onClose={close} maxWidth="320px">
          <MapPopupCard title={title} subtitle={subtitle} className="w-64" onClose={close}>
            <KeyValueRows variant="grid" rows={rows} />
          </MapPopupCard>
        </MapPopup>
      }
      card={
        <MobileFeatureCard
          title={title}
          subtitle={subtitle}
          stackId="sentinel-pixel"
          closeOnBlankMapClick={false}
          onClose={close}
        >
          <KeyValueRows rows={rows} variant="divided" size="sm" />
        </MobileFeatureCard>
      }
    />
  )
}
function Draw({ side, endDraw }: { side: Study['side']; endDraw: Props['endDraw'] }) {
  const { state, cursor, add, undo, setCursor } = useMapSketch('line')
  const [outside, setOutside] = useState(false)
  const first = state.points[0] && position(side, state.points[0])
  const last = cursor && position(side, cursor)
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) endDraw()
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [endDraw])
  return (
    <>
      <MapSketchLayers
        shape="line"
        mode="drawing"
        points={state.points}
        cursor={cursor}
        onCursor={setCursor}
        onRemoveLast={undo}
        onAdd={(ll) => {
          const p = position(side, ll)
          setOutside(!p)
          if (!p) return
          if (first) endDraw(rectangle(first, p))
          else add(ll)
        }}
        onFinish={() => endDraw()}
      />
      {first && last && (
        <MapGeoJsonLayer
          data={outline(side, rectangle(first, last))}
          color="#ffffff"
          fillOpacity={0.13}
          layerOrder={6}
        />
      )}
      <MapOverlay position="top-center" clearChrome className="flex items-center gap-2 p-1 pl-3 text-xs font-medium">
        {outside
          ? 'Choose a point within the square'
          : first
            ? 'Select the opposite corner'
            : 'Select the first corner'}
        <Button variant="ghost" size="icon" aria-label="Cancel drawing" onClick={() => endDraw()}>
          <X />
        </Button>
      </MapOverlay>
    </>
  )
}

function Inspector({ map, study, result: r }: { map: MapRef | null; study: Study; result: Result }) {
  const side = study.side
  const [pin, setPin] = useState<Point | null>(null)
  const [outside, setOutside] = useState(false)
  useEffect(() => {
    if (!map) return
    const inspect = (e: MapMouseEvent) => {
      if (e.defaultPrevented) return
      const ll = e.lngLat.toArray()
      const inside = position(side, ll)
      setOutside(!inside)
      setPin(inside ? ll : null)
    }
    map.on('click', inspect)
    return () => {
      map.off('click', inspect)
    }
  }, [map, side])
  return (
    <>
      {' '}
      {outside && (
        <MapOverlay position="bottom-center" clearChrome className="p-2 text-xs">
          Select a point inside the study square.
        </MapOverlay>
      )}
      {pin && <Pixel pin={pin} study={study} result={r} close={() => setPin(null)} />}
    </>
  )
}

export function ComparisonMap({ study, result: r, view, year, drawing, endDraw, onReady }: Props) {
  const [map, setMap] = useState<MapRef | null>(null)
  const side = study.side
  const bounds = useMemo(() => coordinates(side), [side])
  const aoi = useMemo(() => coordinates(side, r.area), [side, r.area])
  const shape = useMemo(() => outline(side, r.area), [side, r.area])
  const single = view === 'difference' || drawing
  const layers = useMemo(
    () => (photos(view) ? null : [paint(r, view, false), view === 'difference' ? null : paint(r, view, true)]),
    [r, view],
  )
  const center = useMemo(
    () => coordinates(side, { column: side === 'east' ? 52 : 106, row: 84, width: 1, height: 1 })[0],
    [side],
  )
  useEffect(() => {
    onReady(map)
    return () => onReady(null)
  }, [map, onReady])
  useEffect(() => {
    if (!map) return
    map.setMaxBounds([context[3], context[1]])
    map.touchZoomRotate.disableRotation()
    resetView(map, center)
  }, [map, center])
  const names =
    view === 'dates'
      ? [earlier.label, later.label]
      : ['Original · 10 m', methods[view === 'imagery' ? 'lite25' : r.method]]
  function scene(right: boolean) {
    const date = view === 'dates' && !right ? earlier.value : view === 'imagery' ? year : later.value
    const enhanced = right && (view === 'imagery' || (view === 'swipe' && r.method === 'lite25'))
    const pixels = layers?.[right ? 1 : 0]
    return (
      <>
        <MapImageLayer
          id="sentinel-context"
          url={withBase(folder + '/context' + date + '.webp')}
          attribution={credit}
          coordinates={context}
          opacity={0.45}
          layerOrder={0}
        />
        <MapImageLayer
          id="sentinel-scene"
          image={study.pictures[date + (enhanced ? 'model' : 'native')]}
          coordinates={bounds}
          resampling="nearest"
          opacity={1}
          layerOrder={1}
        />
        {pixels && (
          <MapImageLayer
            id="sentinel-overlay"
            image={pixels}
            coordinates={aoi}
            resampling="nearest"
            opacity={1}
            layerOrder={2}
          />
        )}
        <MapGeoJsonLayer
          data={shape}
          color="#ffffff"
          lineWidth={r.area === full ? 1 : 2}
          lineOpacity={0.9}
          fillOpacity={0}
          layerOrder={4}
        />
      </>
    )
  }
  return (
    <Map
      {...camera}
      ref={setMap}
      center={center}
      zoom={14.8}
      controls={
        <MapControls position="top-right" comparison>
          <MapControlButton label="Reset camera" onClick={() => resetView(map, center)}>
            <LocateFixed className="size-4" />
          </MapControlButton>
        </MapControls>
      }
    >
      {scene(false)}
      <div
        aria-hidden={single}
        className={
          'pointer-events-none absolute inset-0 [&_[role=slider]]:pointer-events-auto ' + (single ? 'invisible' : '')
        }
      >
        <MapSwipe
          left={null}
          right={
            <Map
              {...camera}
              center={center}
              zoom={14.8}
              interactive={false}
              attributionControl={false}
              controls={null}
              showLoadingOverlay={false}
            >
              <MirrorCamera source={map} />
              {scene(true)}
            </Map>
          }
          leftLabel={names[0]}
          rightLabel={names[1]}
          compareLabel="Drag to compare"
        />
      </div>
      <MapScaleBar />
      {drawing ? (
        <Draw side={side} endDraw={endDraw} />
      ) : (
        <>
          <MapOverlay clearChrome className="pointer-events-none px-3 py-2 text-xs font-medium max-md:px-2">
            {view === 'difference' ? 'Where classifications differ' : names[0]}
          </MapOverlay>
          {!single && (
            <MapOverlay
              clearChrome
              position="top-right"
              className="pointer-events-none right-14 px-3 py-2 text-xs font-medium max-md:px-2"
            >
              {names[1]}
            </MapOverlay>
          )}
          <Inspector key={side} map={map} study={study} result={r} />
        </>
      )}
      {!photos(view) && (
        <MapLegendPanel
          collapsible
          defaultCollapsed="mobile"
          width="fit"
          title={r.metric + ' ≥ ' + r.threshold.toFixed(2)}
        >
          {legend(r, view).map((item) => (
            <LegendItem key={item.code} label={item.label} color={item.color} />
          ))}
        </MapLegendPanel>
      )}
    </Map>
  )
}
