import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { GeoJSONSource, Layer, Marker, type CameraRef } from '@maplibre/maplibre-react-native'
import { onScreen, spreadNumbers } from '@/pages/dev-indoor-maps/campusLabels'
import { stepCamera } from '@/pages/dev-indoor-maps/stepCamera'
import { campusPalette } from '@/pages/dev-indoor-maps/presentation'
import type { CampusData, Trip, XY } from './model'

const campusBounds: [number, number, number, number] = [-122.8163, 53.88855, -122.8111, 53.8949]

export type CampusOverlay = {
  data?: CampusData
  visible: boolean
  footer: number
  padding: { top: number; bottom: number; left: number; right: number }
  /** What a followed step's cards cover, while one is followed. */
  cards?: { top: number; bottom: number }
  enter(id: string): void
  path(edge: string, point: XY): void
  trip?: Trip
  index?: number
  target?: XY
  reset: number
}

// FieldMap owns the only native camera. Keep the campus sources attached
// under the floor drawings so switching back does not reload the basemap.
export const CampusLayers = memo(function CampusLayers({
  overlay,
  camera,
  view,
  reduced,
  dark,
}: {
  overlay: CampusOverlay
  camera: RefObject<CameraRef | null>
  view: CampusCamera
  reduced: boolean
  dark: boolean
}) {
  const { data, enter, path, trip, index, target, reset, padding, cards, visible } = overlay
  const { width, height } = useWindowDimensions()
  const palette = campusPalette(dark)
  const { badge } = palette
  const overview = trip?.overview
  const extent = trip?.extent
  const section = index === undefined ? undefined : overview?.sections[index]
  const linework = useMemo(() => {
    const lines: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    function line(points: XY[], kind: string) {
      if (points.length > 1)
        lines.features.push({
          type: 'Feature',
          properties: { kind },
          geometry: { type: 'LineString', coordinates: points },
        })
    }
    overview?.walks.forEach((points) => line(points, 'outdoors'))
    overview?.approaches.forEach((points) => line(points, 'outdoors'))
    overview?.indoor.forEach((points) => line(points, 'indoors'))
    if (!overview && extent) line(extent, 'indoors')
    if (section) line(section, 'current')
    return lines
  }, [overview, section, extent])
  const top = cards?.top
  const bottom = cards?.bottom
  const previous = useRef<
    { points?: XY[]; target?: XY; reset: number; left: number; top?: number; bottom?: number } | undefined
  >(undefined)
  useEffect(() => {
    if (!visible) return
    const points = section ?? extent
    // Keep the user's pan/zoom on a return from Plan or 3D. Reframe for
    // another place, route section, orientation or an explicit Fit.
    const last = previous.current
    if (
      last &&
      last.points === points &&
      last.target === target &&
      last.reset === reset &&
      last.left === padding.left &&
      last.top === top &&
      last.bottom === bottom
    )
      return
    previous.current = { points, target, reset, left: padding.left, top, bottom }
    if (section && top !== undefined && bottom !== undefined) {
      // The way ahead is up the screen, as on the floors.
      const view = { width, height, top, bottom, side: padding.right + 20 }
      const { center, ...look } = stepCamera(section, view, { min: 15.5, max: 19.5 })
      camera.current?.easeTo({ center, ...look, pitch: 0, duration: reduced ? 0 : 600 })
      return
    }
    const options = { pitch: 0, bearing: 0, padding, duration: reduced ? 0 : 380 }
    if (!points?.length) {
      if (target) camera.current?.easeTo({ center: target, zoom: 17.8, ...options })
      else camera.current?.fitBounds(campusBounds, options)
      return
    }
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    camera.current?.fitBounds(
      [Math.min(...xs) - 0.00022, Math.min(...ys) - 0.00012, Math.max(...xs) + 0.00022, Math.max(...ys) + 0.00012],
      options,
    )
  }, [camera, visible, padding, section, extent, target, reduced, reset, top, bottom, width, height])
  if (!data) return null
  return (
    <>
      <GeoJSONSource
        id="campus"
        data={data.paths}
        tolerance={0}
        onPress={({ nativeEvent: { features, lngLat } }) => {
          const edge = features.find((f) => f.properties?.edge)?.properties?.edge
          if (typeof edge === 'string') path(edge, [lngLat[0], lngLat[1]])
        }}
      >
        <Layer
          id="campus-roads"
          type="line"
          filter={['!', ['has', 'kind']]}
          paint={{ 'line-color': palette.road, 'line-width': 3, 'line-opacity': 0.55 }}
        />
        <Layer
          id="campus-buildings"
          type="fill"
          filter={['==', ['get', 'kind'], 'building']}
          paint={{
            'fill-color': palette.building,
            'fill-opacity': 0.8,
            'fill-outline-color': palette.buildingOutline,
          }}
        />
        <Layer
          id="campus-paths"
          type="line"
          filter={['==', ['get', 'kind'], 'walk']}
          paint={{ 'line-color': palette.path, 'line-width': 2.5 }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="campus-journey" data={linework} tolerance={0}>
        <Layer
          id="campus-route"
          type="line"
          paint={{
            'line-color': [
              'match',
              ['get', 'kind'],
              'indoors',
              palette.route.indoors,
              'current',
              palette.route.current,
              palette.route.outdoors,
            ],
            'line-width': ['case', ['==', ['get', 'kind'], 'current'], 7, 4],
          }}
        />
      </GeoJSONSource>
      {!trip ? <BuildingNumbers buildings={data.buildings} view={view} enter={enter} badge={badge} /> : null}
      {extent?.length && !section ? (
        <>
          {extent.length > 1 ? <Endpoint key="start" name="Start" at={extent[0]} badge={badge} /> : null}
          <Endpoint
            key="end"
            name={extent.length > 1 ? 'End' : 'Entrance'}
            at={extent[extent.length - 1]}
            badge={badge}
          />
        </>
      ) : null}
      {target && !trip ? (
        <Marker id="chosen-stop" lngLat={target}>
          <View
            style={{
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: palette.chosen,
              borderWidth: 2,
              borderColor: badge.text,
            }}
          />
        </Marker>
      ) : null}
    </>
  )
})

type CameraView = { zoom: number; bearing: number; pitch: number }
// FieldMap tells it where the camera is, as it tells the transit layers. Only the building numbers
// listen, and panning changes nothing they read.
export function campusCamera() {
  let now: CameraView = { zoom: 15, bearing: 0, pitch: 0 }
  const listeners = new Set<() => void>()
  return {
    snapshot: () => now,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update({ zoom, bearing, pitch }: CameraView) {
      const next = { zoom: Math.round(zoom * 20) / 20, bearing: Math.round(bearing), pitch: Math.round(pitch) }
      if (next.zoom === now.zoom && next.bearing === now.bearing && next.pitch === now.pitch) return
      now = next
      listeners.forEach((listener) => listener())
    },
  }
}
type CampusCamera = ReturnType<typeof campusCamera>

/** A badge with the space kept round it, in points. */
const BADGE = { x: 36, y: 28 }

/** Building numbers, kept off each other by the web map's own rule (`campusLabels.ts`). */
function BuildingNumbers({
  buildings,
  view,
  enter,
  badge,
}: {
  buildings: CampusData['buildings']
  view: CampusCamera
  enter(id: string): void
  badge: ReturnType<typeof campusPalette>['badge']
}) {
  const now = useSyncExternalStore(view.subscribe, view.snapshot, view.snapshot)
  const { fontScale } = useWindowDimensions()
  const moves = useMemo(() => {
    const homes = buildings.map(({ at }) => onScreen(now)(at))
    const spots = spreadNumbers(homes, { x: BADGE.x * fontScale, y: BADGE.y * fontScale })
    return spots.map(
      (spot, i): XY | undefined => spot && [Math.round(spot.x - homes[i].x), Math.round(spot.y - homes[i].y)],
    )
  }, [buildings, now, fontScale])
  return buildings.map(({ id, at }, i) =>
    moves[i] ? (
      <Marker
        key={id}
        id={'campus-' + id}
        lngLat={at}
        offset={moves[i]}
        accessible
        accessibilityRole="button"
        accessibilityLabel={id === 'P01' ? 'Bus shelter' : 'Enter building ' + id}
        onPress={() => enter(id)}
      >
        <View
          style={{
            backgroundColor: id === 'P01' ? badge.bus : badge.building,
            borderRadius: 10,
            paddingHorizontal: 6,
            paddingVertical: 4,
            borderWidth: 1,
            borderColor: badge.text,
          }}
        >
          <Text style={{ color: badge.text, fontSize: 12, fontWeight: '700' }}>{id === 'P01' ? 'Bus' : id}</Text>
        </View>
      </Marker>
    ) : null,
  )
}

function Endpoint({ name, at, badge }: { name: string; at: XY; badge: ReturnType<typeof campusPalette>['badge'] }) {
  return (
    <Marker id={'route-' + name} lngLat={at} anchor={name === 'Start' ? 'bottom' : 'top'} accessibilityLabel={name}>
      <View
        style={{
          backgroundColor: name === 'Start' ? badge.start : badge.end,
          borderRadius: 12,
          paddingVertical: 3,
          paddingHorizontal: 7,
          borderWidth: 1,
          borderColor: badge.text,
        }}
      >
        <Text style={{ color: badge.text, fontSize: 12, fontWeight: '700' }}>{name}</Text>
      </View>
    </Marker>
  )
}
