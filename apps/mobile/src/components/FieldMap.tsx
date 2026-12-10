import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native'
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import { StyleSheet } from 'react-native'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { accuracyRing, type Fix } from '../location/useLocation'
import { observationFeatures, packFeatures } from '../pack/mapFeatures'
import type { PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'

export interface FieldMapHandle {
  fit(bounds: [number, number, number, number]): void
  centre(lon: number, lat: number): void
}

interface Props {
  mapStyle: string | object
  /** Symbol (text) layers only where the style names glyphs; a local archive's style has none. */
  labels: boolean
  issues: readonly FieldIssue[]
  activeIssueId: string | null
  observations: readonly PhoneObservation[]
  fix: Fix | null
  pending: Coordinate | null
  initialBounds: [number, number, number, number] | null
  onPress(coordinate: Coordinate): void
}

const BC: [number, number, number, number] = [-139, 48.2, -114, 60]

export const FieldMap = forwardRef<FieldMapHandle, Props>(function FieldMap(props, ref) {
  const camera = useRef<CameraRef>(null)
  useImperativeHandle(ref, () => ({
    fit: (bounds) => camera.current?.fitBounds(bounds, { padding: { top: 80, right: 40, bottom: 160, left: 40 }, duration: 600 }),
    centre: (lon, lat) => camera.current?.flyTo({ center: [lon, lat], zoom: 16, duration: 600 }),
  }))
  const pack = useMemo(() => packFeatures(props.issues, props.activeIssueId), [props.issues, props.activeIssueId])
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
      features: props.pending ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: props.pending } }] : [],
    }),
    [props.pending],
  )

  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={props.mapStyle as string}
      attribution
      logo={false}
      compass
      scaleBar
      onPress={(event) => {
        const { lngLat } = event.nativeEvent
        props.onPress([lngLat[0], lngLat[1]])
      }}
    >
      <Camera ref={camera} initialViewState={{ bounds: props.initialBounds ?? BC, padding: { top: 80, right: 40, bottom: 160, left: 40 } }} />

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
        <Layer type="line" id="check-range" paint={{ 'line-color': ['get', 'colour'], 'line-width': 9, 'line-opacity': 0.55 }} />
      </GeoJSONSource>

      <GeoJSONSource id="ticks" data={pack.ticks}>
        <Layer
          type="circle"
          id="tick"
          paint={{ 'circle-radius': 3, 'circle-color': '#ffffff', 'circle-stroke-color': '#333333', 'circle-stroke-width': 1 }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="tick-label"
            minzoom={13}
            layout={{ 'text-field': ['get', 'label'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top' }}
            paint={{ 'text-color': '#222222', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 }}
          />
        ) : null}
      </GeoJSONSource>

      <GeoJSONSource id="check-points" data={pack.checkPoints}>
        <Layer
          type="circle"
          id="check"
          paint={{ 'circle-radius': 8, 'circle-color': ['get', 'colour'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 }}
        />
        {props.labels ? (
          <Layer
            type="symbol"
            id="check-label"
            layout={{ 'text-field': ['get', 'label'], 'text-size': 13, 'text-offset': [0, -1.4], 'text-anchor': 'bottom' }}
            paint={{ 'text-color': '#111111', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
          />
        ) : null}
      </GeoJSONSource>

      <GeoJSONSource id="observations" data={observed}>
        <Layer
          type="circle"
          id="observation"
          paint={{
            'circle-radius': 6,
            'circle-color': ['case', ['get', 'linked'], '#ff8c2f', '#ffd23f'],
            'circle-stroke-color': '#1a1a1a',
            'circle-stroke-width': 1.5,
          }}
        />
      </GeoJSONSource>

      <GeoJSONSource id="pending" data={pending}>
        <Layer
          type="circle"
          id="pending"
          paint={{ 'circle-radius': 10, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#111111', 'circle-stroke-width': 3 }}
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
          paint={{ 'circle-radius': 7, 'circle-color': '#2a7de1', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 }}
        />
      </GeoJSONSource>
    </Map>
  )
})
