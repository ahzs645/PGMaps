import { cityView } from '@/lib/mapApps/controls'
import { ornamentsRespectSafeArea } from './theme'
import { mapControlInset } from './MapChrome'
import { MapScale, type MapScaleHandle } from './MapScale'
import type { View } from '../offline/area'
import { frameView, type FrameRect } from '../offline/frame'
import type { MapCamera } from '@/lib/mapApps/links'
import { SelectionOverlay } from '../maps/SelectionOverlay'
import { useReduceMotion } from './useMapMotion'
import { previewLimit } from '@/lib/fieldNotes/notebook'
import { photoUri } from '../storage/expoStorage'
import { surveyId, surveyData, type Survey } from '../field/survey'
import { MapLayers } from '../maps/MapLayers'
import type { Workspace } from '../maps/useMapWorkspace'
import {
  Camera,
  GeoJSONSource,
  Marker,
  Layer,
  Map,
  type ViewState,
  type MapRef,
  type CameraRef,
} from '@maplibre/maplibre-react-native'
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Image, StyleSheet, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { countStyle, ONLINE_LABEL_FONT } from '../basemap/styles'
import { accuracyRing, type Fix } from '../location/useLocation'
import { observationFeatures, packFeatures } from '../pack/mapFeatures'
import type { PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import { openBounds, revealCenter } from '@/lib/mapApps/interaction'

// Native fits use asymmetric padding to clear the map controls. The map's
// reported centre refers to that padded viewport, even after panning.
export type CameraPose = { fitted: boolean; pitch: number; bearing: number }
export type TabCamera = MapCamera & Partial<CameraPose>

export interface FieldMapHandle {
  followTable(top: number): void
  showAttribution(): Promise<void>
  visibleBounds(): Promise<View['bounds']>
  reveal(lng: number, lat: number, current: () => boolean): Promise<void>
  view(): Promise<View>
  frameView(rect: FrameRect): Promise<View>
  beginFrame(): () => void
  move(view: TabCamera): void
  fit(bounds: [number, number, number, number]): void
  centre(lon: number, lat: number): void
}

interface Props {
  attributionPosition?: { top: number; right: number }
  footerHeight: number
  landscape: boolean
  workspace: Workspace
  mapStyle: string | object
  darkMap: boolean
  drawing: boolean
  /** Symbol (text) layers only where the style names glyphs; a local archive's style has none. */
  labels: boolean
  issues: readonly FieldIssue[]
  activeIssueId: string | null
  observations: readonly PhoneObservation[]
  fix: Fix | null
  surveys?: Survey[]
  draft?: Survey
  activeVertex?: number
  pending: Coordinate | null
  initialBounds: [number, number, number, number] | null
  onPress(coordinate: Coordinate): void
  onNote?(id: string): void
}

const BC: [number, number, number, number] = [-139, 48.2, -114, 60]

/**
 * What the screen's own chrome covers past the safe area, in points, with a margin (`App.tsx`,
 * `MapChrome.tsx`): the pack bar at the top with room for a label above the road's end; the
 * position line and the row of actions at the foot; the round camera buttons down the right edge.
 * A fit padded by less puts the ends of the road under them: on an iPhone 17 a 400 m road fitted
 * with 80 and 160 had its first and last 30 m behind the bar and the buttons.
 */
const CHROME_TOP = 100
const CHROME_BOTTOM = 200
const CHROME_RIGHT = 72

export const FieldMap = forwardRef<FieldMapHandle, Props>(function FieldMap(props, ref) {
  const reduced = useReduceMotion()
  const camera = useRef<CameraRef>(null)
  const native = useRef<MapRef>(null)
  const lastCamera = useRef<Pick<ViewState, 'center' | 'zoom' | 'bearing' | 'pitch'> | undefined>(undefined)
  const fitted = useRef(!props.workspace.offline && props.workspace.inField)
  const scale = useRef<MapScaleHandle>(null)
  const [styleRevision, setStyleRevision] = useState(0)
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  // Keep the camera target above the half-height chart and below the key.
  const { frame } = props.workspace.presentation
  const covered = frame.left || frame.bottom < height
  const focusPadding = covered
    ? {
        top: insets.top + 36,
        left: frame.left + 30,
        right: insets.right + 30,
        bottom: height - frame.bottom + 36,
      }
    : undefined
  const safe = ornamentsRespectSafeArea ? { top: 0, right: 0 } : insets
  // The app's own labels are set light on the dark basemap and dark on the light one.
  const dark = props.darkMap
  const labelPaint = { 'text-color': dark ? '#f2f2f7' : '#1c1c1e', 'text-halo-color': dark ? '#000000' : '#ffffff' }
  const padding = useMemo(
    () => ({
      top: insets.top + (props.landscape ? 64 : CHROME_TOP),
      right: insets.right + CHROME_RIGHT,
      bottom: insets.bottom + (props.landscape ? 90 : CHROME_BOTTOM),
      left: insets.left + 40,
    }),
    [insets.top, insets.bottom, insets.left, insets.right, props.landscape],
  )
  useImperativeHandle(
    ref,
    () => ({
      followTable(top) {
        if (props.workspace.panel === 'table') scale.current?.followTable(top)
      },
      async showAttribution() {
        if (!native.current) throw Error('Wait for the map to open.')
        await native.current.showAttribution()
      },
      async view() {
        if (!native.current) throw Error('Wait for the map to open.')
        const { center, zoom, bounds } = await native.current.getViewState()
        return { camera: { lng: center[0], lat: center[1], z: zoom }, bounds }
      },
      beginFrame() {
        const original = lastCamera.current
        const inset = fitted.current ? padding : undefined
        if (original && (original.bearing || original.pitch))
          camera.current?.jumpTo({ center: original.center, bearing: 0, pitch: 0, padding: inset })
        return () => {
          if (original) camera.current?.jumpTo({ ...original, padding: inset })
        }
      },
      async frameView(rect) {
        const renderer = native.current
        if (!renderer) throw Error('Wait for the map to open.')
        return frameView(rect, await renderer.getViewState(), (point) => renderer.unproject(point))
      },
      async visibleBounds() {
        const renderer = native.current
        if (!renderer) throw Error('Wait for the map to open.')
        const { bounds } = await renderer.getViewState()
        return openBounds(frame, bounds, (point) => renderer.unproject(point))
      },
      async reveal(lng, lat, current) {
        const renderer = native.current
        if (!renderer) return
        const point = await renderer.project([lng, lat])
        const pixel = revealCenter(frame, point, insets.top)
        if (!pixel) return
        const center = await renderer.unproject(pixel)
        if (current() && renderer === native.current && center.every(Number.isFinite)) {
          fitted.current = false
          camera.current?.easeTo({ center, duration: reduced ? 0 : 280 })
        }
      },
      move: ({ lng, lat, z, fitted: restoreFit, pitch, bearing }) => {
        fitted.current = !!restoreFit && !focusPadding
        const target = {
          center: [lng, lat] as [number, number],
          padding: fitted.current ? padding : focusPadding,
          zoom: z,
          pitch,
          bearing,
        }
        if (reduced) camera.current?.jumpTo(target)
        else camera.current?.flyTo({ ...target, duration: 460 })
      },
      fit: (bounds) => {
        fitted.current = !focusPadding
        camera.current?.fitBounds(bounds, {
          padding: focusPadding ?? padding,
          duration: reduced ? 0 : 600,
        })
      },
      centre: (lon, lat) => {
        fitted.current = false
        camera.current?.flyTo({ center: [lon, lat], zoom: 16, duration: 600 })
      },
    }),
    [padding, reduced, insets.top, frame, focusPadding, props.workspace.panel],
  )
  const measurements = useMemo(
    () => surveyData(props.surveys ?? [], props.draft, props.activeVertex),
    [props.surveys, props.draft, props.activeVertex],
  )
  const pack = useMemo(() => packFeatures(props.issues, props.activeIssueId), [props.issues, props.activeIssueId])
  const previews = useMemo(() => {
    const pins: {
      id: string
      name: string
      shape?: boolean
      position: [number, number]
      label: string
      date: string
    }[] = []
    for (const o of props.observations)
      if (o.photo)
        pins.push({
          id: o.id,
          name: o.photo,
          position: [o.coordinate[0], o.coordinate[1]],
          label: o.title || o.caption || 'Point',
          date: o.recordedAt,
        })
    for (const s of props.surveys ?? [])
      if (s.photo)
        pins.push({
          id: surveyId(s),
          name: s.photo,
          position: s.points[0],
          shape: true,
          label: s.title || s.caption || 'Measurement',
          date: s.at,
        })
    return pins.sort((a, b) => b.date.localeCompare(a.date)).slice(0, previewLimit)
  }, [props.observations, props.surveys])
  const observed = useMemo(() => observationFeatures(props.observations), [props.observations])
  const position = useMemo<GeoJSON.FeatureCollection>(() => {
    const fix = props.fix
    if (!fix) return { type: 'FeatureCollection', features: [] }
    return {
      type: 'FeatureCollection',
      features: [
        ...(fix.accuracyM
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'accuracy' },
                geometry: { type: 'Polygon' as const, coordinates: [accuracyRing(fix.lon, fix.lat, fix.accuracyM)] },
              },
            ]
          : []),
        { type: 'Feature', properties: { kind: 'fix' }, geometry: { type: 'Point', coordinates: [fix.lon, fix.lat] } },
      ],
    }
  }, [props.fix])
  const pending = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: props.pending
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: props.pending } }]
        : [],
    }),
    [props.pending],
  )

  const counts = useMemo(() => countStyle(props.mapStyle, dark), [props.mapStyle, dark])
  const map = (
    <Map
      ref={native}
      style={StyleSheet.absoluteFill}
      mapStyle={props.mapStyle as string}
      // The shared information control opens the native attribution dialog.
      attribution={false}
      attributionPosition={
        props.attributionPosition && {
          top: Math.max(0, props.attributionPosition.top - (ornamentsRespectSafeArea ? insets.top : 0)),
          right: Math.max(0, props.attributionPosition.right - (ornamentsRespectSafeArea ? insets.right : 0)),
        }
      }
      compassPosition={{
        top: safe.top + (props.landscape ? 12 : 126),
        right: safe.right + (props.landscape ? 78 : 16),
      }}
      logo={false}
      compass={!props.workspace.framing}
      touchRotate={!props.workspace.framing}
      touchPitch={!props.workspace.framing}
      scaleBar={false}
      onRegionWillChange={({ nativeEvent }) => {
        if (props.workspace.framing) props.workspace.setFrameMoving(true)
        if (nativeEvent.userInteraction) props.workspace.onMapInteraction()
      }}
      onRegionIsChanging={({ nativeEvent }) => scale.current?.update(nativeEvent.pitch, true)}
      onDidFinishLoadingStyle={() => setStyleRevision((i) => i + 1)}
      onRegionDidChange={({ nativeEvent: v }) => {
        lastCamera.current = { center: v.center, zoom: v.zoom, bearing: v.bearing, pitch: v.pitch }
        scale.current?.update(v.pitch)
        props.workspace.onCamera(
          { lng: v.center[0], lat: v.center[1], z: v.zoom },
          v.userInteraction ? v.bounds : undefined,
          { fitted: fitted.current, pitch: v.pitch, bearing: v.bearing },
        )
      }}
      onPress={(event) => {
        props.workspace.onMapInteraction()
        const { lngLat } = event.nativeEvent
        props.onPress([lngLat[0], lngLat[1]])
      }}
    >
      <Camera
        ref={camera}
        initialViewState={
          props.workspace.offline
            ? {
                center: [props.workspace.offline.camera.lng, props.workspace.offline.camera.lat],
                zoom: props.workspace.offline.camera.z,
              }
            : props.workspace.inField
              ? { bounds: props.initialBounds ?? BC, padding }
              : { center: [cityView.lng, cityView.lat], zoom: cityView.z }
        }
      />
      <MapLayers
        counts={counts}
        styleRevision={styleRevision}
        workspace={props.workspace}
        labels={props.labels}
        drawing={props.drawing}
      />
      {props.workspace.framing?.polygon ? (
        <GeoJSONSource
          id="download-preview"
          data={{ type: 'Feature', properties: {}, geometry: props.workspace.framing.polygon }}
        >
          <Layer type="fill" id="download-shape" paint={{ 'fill-color': '#007aff', 'fill-opacity': 0.15 }} />
          <Layer type="line" id="download-halo" paint={{ 'line-color': '#ffffff', 'line-width': 5 }} />
          <Layer type="line" id="download-outline" paint={{ 'line-color': '#007aff', 'line-width': 2.5 }} />
        </GeoJSONSource>
      ) : null}
      <SelectionOverlay w={props.workspace} reduced={reduced} />

      {measurements.features.length ? (
        <GeoJSONSource
          id="measurements"
          data={measurements}
          onPress={
            props.onNote
              ? (event) => {
                  const id = event.nativeEvent.features[0]?.properties?.id
                  if (typeof id === 'string') props.onNote?.(id)
                }
              : undefined
          }
        >
          <Layer
            type="fill"
            id="survey-fill"
            filter={['==', ['geometry-type'], 'Polygon']}
            paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 }}
          />
          <Layer
            type="line"
            id="survey-edges"
            filter={['!=', ['geometry-type'], 'Point']}
            paint={{ 'line-color': ['case', ['get', 'draft'], '#b34703', ['get', 'color']], 'line-width': 3 }}
          />
          <Layer
            type="circle"
            id="survey-vertices"
            filter={['==', ['geometry-type'], 'Point']}
            paint={{
              'circle-color': ['case', ['boolean', ['get', 'selectedVertex'], false], '#2563eb', '#b34703'],
              'circle-radius': ['case', ['boolean', ['get', 'selectedVertex'], false], 10, 5],
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#ffffff',
            }}
          />
        </GeoJSONSource>
      ) : null}
      <GeoJSONSource id="issued-lines" data={pack.lines}>
        <Layer
          type="line"
          id="issued-line-casing"
          paint={{ 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
        <Layer
          type="line"
          id="issued-line"
          paint={{
            'line-color': ['case', ['get', 'active'], '#d82f1f', '#a0645e'],
            'line-width': 4,
          }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="check-ranges" data={pack.checkRanges}>
        <Layer
          type="line"
          id="check-range"
          paint={{ 'line-color': ['get', 'colour'], 'line-width': 9, 'line-opacity': 0.55 }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="ticks" data={pack.ticks}>
        <Layer
          type="circle"
          id="tick"
          paint={{
            'circle-radius': 3,
            'circle-color': '#ffffff',
            'circle-stroke-color': '#333333',
            'circle-stroke-width': 1,
          }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="tick-label"
            minzoom={13}
            layout={{
              'text-field': ['get', 'label'],
              'text-font': ONLINE_LABEL_FONT,
              'text-size': 11,
              'text-offset': [0, 1.1],
              'text-anchor': 'top',
            }}
            paint={{ ...labelPaint, 'text-halo-width': 1.5 }}
          />
        ) : null}
      </GeoJSONSource>

      <GeoJSONSource id="check-points" data={pack.checkPoints}>
        <Layer
          type="circle"
          id="check"
          paint={{
            'circle-radius': 8,
            'circle-color': ['get', 'colour'],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="check-label"
            layout={{
              'text-field': ['get', 'label'],
              'text-font': ONLINE_LABEL_FONT,
              'text-size': 13,
              'text-offset': [0, -1.4],
              'text-anchor': 'bottom',
            }}
            paint={{ ...labelPaint, 'text-halo-width': 2 }}
          />
        ) : null}
      </GeoJSONSource>

      <GeoJSONSource
        id="observations"
        data={observed}
        onPress={
          props.onNote
            ? (event) => {
                const id = event.nativeEvent.features[0]?.properties?.id
                if (typeof id === 'string') props.onNote?.(id)
              }
            : undefined
        }
      >
        <Layer
          type="circle"
          id="observation"
          paint={{
            'circle-radius': ['case', ['get', 'hasPhoto'], 9, 6],
            'circle-color': [
              'coalesce',
              ['get', 'color'],
              ['case', ['get', 'hasPhoto'], '#007c76', ['get', 'linked'], '#ff8c2f', '#ffd23f'],
            ],
            'circle-stroke-color': '#1a1a1a',
            'circle-stroke-width': 1.5,
          }}
        />
      </GeoJSONSource>

      {props.onNote
        ? previews.map((pin) => (
            <Marker
              key={pin.id}
              id={'photo-' + pin.id}
              lngLat={pin.position}
              anchor={pin.shape ? 'left' : 'bottom'}
              offset={pin.shape ? [8, 0] : [0, -9]}
              onPress={() => props.onNote?.(pin.id)}
            >
              <Image
                accessibilityLabel={'Open photo for ' + pin.label}
                source={{ uri: photoUri(pin.name) }}
                style={{ width: 44, height: 44, borderRadius: 11, borderColor: '#ffffff', borderWidth: 2 }}
                resizeMode="cover"
              />
            </Marker>
          ))
        : null}
      <GeoJSONSource id="pending" data={pending}>
        <Layer
          type="circle"
          id="pending"
          paint={{
            'circle-radius': 10,
            'circle-color': 'rgba(0,0,0,0)',
            'circle-stroke-color': '#111111',
            'circle-stroke-width': 3,
          }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="position" data={position}>
        <Layer
          type="fill"
          id="position-accuracy"
          filter={['==', ['get', 'kind'], 'accuracy']}
          paint={{ 'fill-color': '#2a7de1', 'fill-opacity': 0.15, 'fill-outline-color': '#2a7de1' }}
        />
        <Layer
          type="circle"
          id="position-dot"
          filter={['==', ['get', 'kind'], 'fix']}
          paint={{
            'circle-radius': 7,
            'circle-color': '#2a7de1',
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2.5,
          }}
        />
      </GeoJSONSource>
    </Map>
  )
  return (
    <>
      {map}
      {!props.workspace.framing ? (
        <MapScale
          ref={scale}
          settings={props.workspace.scale}
          onChange={props.workspace.setScale}
          reduced={reduced}
          map={native}
          styleRevision={styleRevision}
          left={Math.max(insets.left, frame.left) + mapControlInset}
          footer={Math.max(insets.bottom, props.footerHeight)}
          sheetTop={frame.bottom}
        />
      ) : null}
    </>
  )
})
