import { cityView } from '@/lib/mapApps/controls'
import { ornamentsRespectSafeArea } from './theme'
import { MapScale, type MapScaleHandle } from './MapScale'
import type { View } from '../offline/area'
import type { MapCamera } from '@/lib/mapApps/links'
import { SelectionOverlay, useReduceMotion } from '../maps/SelectionOverlay'
import { previewLimit } from '@/lib/fieldNotes/notebook'
import { photoUri } from '../storage/expoStorage'
import { surveyId, surveyData, type Survey } from '../field/survey'
import { MapLayers } from '../maps/MapLayers'
import type { Workspace } from '../maps/useMapWorkspace'
import { Camera, GeoJSONSource, Marker, Layer, Map, type MapRef, type CameraRef } from '@maplibre/maplibre-react-native'
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Image, StyleSheet, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { countStyle, ONLINE_LABEL_FONT } from '../basemap/styles'
import { accuracyRing, type Fix } from '../location/useLocation'
import { observationFeatures, packFeatures } from '../pack/mapFeatures'
import type { PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'

export interface FieldMapHandle {
  view(): Promise<View>
  move(view: MapCamera): void
  fit(bounds: [number, number, number, number]): void
  centre(lon: number, lat: number): void
}

interface Props {
  headerHeight: number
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
  const scale = useRef<MapScaleHandle>(null)
  const [styleRevision, setStyleRevision] = useState(0)
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  // Keep the camera target above the half-height chart and below the key.
  const sheetInset = props.workspace.previewSheet ? Math.round(height * 0.34) : 0
  // In landscape the scale and attribution share the top row with the shortened map title.
  const safe = ornamentsRespectSafeArea ? { top: 0, right: 0 } : insets
  const ornamentTop = safe.top + (props.landscape ? 18 : Math.max(112, props.headerHeight - insets.top + 10))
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
      async view() {
        if (!native.current) throw Error('Wait for the map to open.')
        const { center, zoom, bounds } = await native.current.getViewState()
        return { camera: { lng: center[0], lat: center[1], z: zoom }, bounds }
      },
      move: ({ lng, lat, z }) => {
        if (reduced) camera.current?.jumpTo({ center: [lng, lat], zoom: z })
        else camera.current?.flyTo({ center: [lng, lat], zoom: z, duration: 460 })
      },
      fit: (bounds) => camera.current?.fitBounds(bounds, { padding, duration: 600 }),
      centre: (lon, lat) => camera.current?.flyTo({ center: [lon, lat], zoom: 16, duration: 600 }),
    }),
    [padding, reduced],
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

  const map = (
    <Map
      ref={native}
      style={StyleSheet.absoluteFill}
      mapStyle={props.mapStyle as string}
      contentInset={{ bottom: sheetInset }}
      attribution
      attributionPosition={{ top: ornamentTop, right: safe.right + 23 }}
      compassPosition={{ top: safe.top + 72, right: safe.right + (props.landscape ? 76 : 16) }}
      logo={false}
      compass
      scaleBar={false}
      onRegionWillChange={() => scale.current?.hide()}
      onDidFinishLoadingStyle={() => setStyleRevision((i) => i + 1)}
      onRegionDidChange={({ nativeEvent: v }) => {
        scale.current?.update(v.pitch)
        props.workspace.onCamera({ lng: v.center[0], lat: v.center[1], z: v.zoom })
      }}
      onPress={(event) => {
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
        counts={countStyle(props.mapStyle, dark)}
        styleRevision={styleRevision}
        workspace={props.workspace}
        labels={props.labels}
        drawing={props.drawing}
      />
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
      <MapScale
        ref={scale}
        map={native}
        styleRevision={styleRevision}
        top={ornamentTop + insets.top - safe.top}
        right={insets.right + 60}
      />
    </>
  )
})
