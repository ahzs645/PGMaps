import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { GeoJSONSource, Layer, Marker, type CameraRef, type ViewState } from '@maplibre/maplibre-react-native'
import { onScreen, spreadNumbers } from '@/pages/dev-indoor-maps/campusLabels'
import { stepCamera } from '@/pages/dev-indoor-maps/stepCamera'
import { pathCeiling } from '@/pages/dev-indoor-maps/outdoorVisibility'
import { campusPalette, drawnColour, drawingColours, slopeColours } from '@/pages/dev-indoor-maps/presentation'
import type { NetworkSlopes } from '@/pages/dev-indoor-maps/campusGround'
import { ROW_ICONS } from '../components/native/RowIcon'
import { FloorLayers } from './FloorLayers'
import { routeBadges } from './floorInteractions'
import type { NativeFloor } from './nativeFloor'
import { MarkLayer } from './MarkLayer'
import type { CampusData, FieldMark, Level, Trip, XY } from './model'

const campusBounds: [number, number, number, number] = [-122.8163, 53.88855, -122.8111, 53.8949]
const emptyGrades: NetworkSlopes['lines'] = { type: 'FeatureCollection', features: [] }

export type CampusOverlay = {
  data?: CampusData
  grades?: NetworkSlopes['lines']
  visible: boolean
  floor?: NativeFloor
  plan: boolean
  building: boolean
  number?: string
  room(id: string): void
  marks: FieldMark[]
  /** The mark on show. */
  mark?: string
  pickMark(id: string): void
  /** Fills by room number, in place of the colours of what the rooms are for. */
  fills?: [room: string, fill: string][]
  transfer(hit: { go: Level }): void
  mesh?(point: XY): void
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

/** Empty layers that hold the order: Android adds sources again in an order of its own when the map's style changes. */
export const campusAbove = {
  ground: 'campus-above-ground',
  floor: 'campus-above-floor',
  journey: 'campus-above-journey',
} as const

/**
 * A source whose colours are read from the data is another one in light and in dark. A change of appearance replaces
 * the map's style, and Android keeps the drawn tiles of a source that comes back under the same id, in the old colours.
 */
const campusSource = (dark: boolean) => (id: string) => id + (dark ? '-dark' : '')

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
  const { data, enter, path, trip, index, target, reset, padding, cards, visible, floor, plan } = overlay
  const mesh = !!overlay.mesh
  const { width, height } = useWindowDimensions()
  const palette = campusPalette(dark)
  const { badge } = palette
  const source = campusSource(dark)
  const overview = !floor ? trip?.overview : undefined
  const lines = useMemo(() => {
    const route = trip?.floors
    return floor && route
      ? [...route.lines, ...route.thresholds].filter((line) => line.level === floor.level)
      : undefined
  }, [trip, floor])
  const extent = useMemo(() => (floor ? lines?.flatMap((line) => line.path) : trip?.extent), [floor, lines, trip])
  const leave = index === undefined ? undefined : trip?.floors?.steps[index]
  const step = leave?.arrival && leave.arrival.level === floor?.level ? leave.arrival : leave
  const section =
    index === undefined
      ? undefined
      : floor
        ? step?.level === floor.level
          ? step.path
          : undefined
        : overview?.sections[index]?.points
  const linework = useMemo(() => {
    const features: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    function line(points: XY[], kind: string) {
      if (points.length > 1)
        features.features.push({
          type: 'Feature',
          properties: { kind },
          geometry: { type: 'LineString', coordinates: points },
        })
    }
    overview?.drawnWalks.forEach(({ points }) => line(points, 'outdoors'))
    overview?.approaches.forEach(({ points }) => line(points, 'outdoors'))
    overview?.indoor.forEach((points) => line(points, 'indoors'))
    if (lines) lines.forEach(({ path }) => line(path, 'indoors'))
    else if (!overview && extent) line(extent, 'indoors')
    if (section?.length === 1)
      features.features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: section[0] },
        properties: { kind: 'transfer' },
      })
    else if (section) line(section, 'current')
    return features
  }, [overview, section, extent, lines])
  const badges = useMemo(() => (floor && trip?.floors ? routeBadges(floor.level, trip.floors) : []), [trip, floor])
  const top = cards?.top
  const bottom = cards?.bottom
  const previous = useRef<
    | {
        floor?: NativeFloor
        pitch: number
        points?: XY[]
        target?: XY
        reset: number
        left: number
        /** The room kept at the foot, and when the view was framed. */
        foot: number
        at: number
        top?: number
        bottom?: number
      }
    | undefined
  >(undefined)
  useEffect(() => {
    const viewCamera = camera.current
    if (!visible || !viewCamera) return
    // A native camera command can finish after closing the map or a reload.
    const interrupted = (error: unknown) => {
      if (camera.current === viewCamera) console.warn('Could not frame the campus', error)
    }
    const points = section ?? extent
    const pitch = !plan ? 42 : 0
    // Keep the user's pan/zoom on a return from Plan or 3D. Reframe for
    // another place, route section, orientation or an explicit Fit.
    const last = previous.current
    const now = performance.now()
    // A trip is framed before its card is measured. The card's height comes at once after; a later change is no
    // reason to take the map from the user.
    const measured = !!last && !!points?.length && last.foot !== padding.bottom && now - last.at < 1000
    if (
      last &&
      !measured &&
      last.floor === floor &&
      last.points === points &&
      last.target === target &&
      last.reset === reset &&
      last.left === padding.left &&
      last.top === top &&
      last.bottom === bottom
    ) {
      if (last.pitch !== pitch) {
        last.pitch = pitch
        void viewCamera.setStop({ pitch, duration: reduced ? 0 : 300, easing: 'ease' }).catch(interrupted)
      }
      return
    }
    previous.current = {
      floor,
      pitch,
      points,
      target,
      reset,
      left: padding.left,
      foot: padding.bottom,
      at: now,
      top,
      bottom,
    }
    if (section && top !== undefined && bottom !== undefined) {
      // The way ahead is up the screen, as on the floors.
      const view = { width, height, top, bottom, side: padding.right + 20 }
      const { center, ...look } = stepCamera(section, view, { min: 15.5, max: floor ? 21 : 19.5 })
      viewCamera.setStop({ easing: 'ease', center, ...look, pitch, duration: reduced ? 0 : 600 }).catch(interrupted)
      return
    }
    const options = { pitch, bearing: 0, padding, duration: reduced ? 0 : 380 }
    // Native fitBounds can use the previous pitched perspective to fit another floor or a trip, which leaves its
    // ends under the cards. Compute the fit independently of the previous view.
    const framed = ([w, s, e, n]: readonly [number, number, number, number], min: number, max: number) => {
      const { center, zoom } = stepCamera(
        [
          [w, s],
          [e, n],
        ],
        {
          width: width - padding.left - padding.right,
          height: height - padding.top - padding.bottom,
          top: 0,
          bottom: 0,
          side: 0,
        },
        { min, max, heightShare: 0.83 },
        0,
      )
      return { center, zoom }
    }
    if (!points?.length) {
      if (target && !(floor && last?.reset !== reset && last?.target === target))
        viewCamera
          .setStop({
            easing: 'ease',
            center: target,
            zoom: floor ? (overlay.building ? 18.7 : 19.05) : 17.8,
            ...options,
          })
          .catch(interrupted)
      else if (floor)
        viewCamera.setStop({ easing: 'ease', ...options, ...framed(floor.bounds, 15.5, 20) }).catch(interrupted)
      else viewCamera.setStop({ ...options, bounds: campusBounds, easing: 'fly' }).catch(interrupted)
      return
    }
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    const box = [
      Math.min(...xs) - 0.00022,
      Math.min(...ys) - 0.00012,
      Math.max(...xs) + 0.00022,
      Math.max(...ys) + 0.00012,
    ] as const
    viewCamera
      .setStop({
        ...options,
        easing: 'fly',
        ...(pitch ? framed(box, 13, 20) : { bounds: [...box] }),
      })
      .catch(interrupted)
  }, [
    camera,
    visible,
    padding,
    section,
    extent,
    target,
    reduced,
    reset,
    top,
    bottom,
    width,
    height,
    floor,
    plan,
    overlay.building,
  ])
  if (!data) return null
  const ceiling = pathCeiling(floor?.level)
  return (
    <>
      <GeoJSONSource id="campus-order" data={emptyGrades}>
        {Object.values(campusAbove).map((id) => (
          <Layer key={id} type="circle" id={id} />
        ))}
      </GeoJSONSource>
      <GeoJSONSource
        key={source('campus')}
        id={source('campus')}
        data={data.paths}
        tolerance={0}
        onPress={({ nativeEvent: { features, lngLat } }) => {
          if (floor) return
          const edge = features.find((f) => f.properties?.edge)?.properties?.edge
          if (typeof edge === 'string') path(edge, [lngLat[0], lngLat[1]])
        }}
      >
        <Layer
          id="campus-roads"
          beforeId={campusAbove.ground}
          type="line"
          filter={['!', ['has', 'kind']]}
          paint={{ 'line-color': palette.road, 'line-width': 3, 'line-opacity': 0.55 }}
        />
        <Layer
          id="campus-buildings"
          beforeId={campusAbove.ground}
          type="fill"
          filter={['==', ['get', 'kind'], 'building']}
          paint={{
            'fill-color': palette.building,
            'fill-opacity': 0.8,
            'fill-outline-color': palette.buildingOutline,
          }}
        />
        <Layer
          id="campus-roofs"
          beforeId={campusAbove.ground}
          type="fill-extrusion"
          filter={['has', 'height']}
          layout={{ visibility: !floor && !plan ? 'visible' : 'none' }}
          paint={{
            'fill-extrusion-color': ['coalesce', ['get', dark ? 'dark' : 'colour'], palette.building],
            'fill-extrusion-height': ['get', 'height'],
          }}
        />
        <Layer
          id="campus-entrance-links"
          beforeId={campusAbove.ground}
          type="line"
          filter={['==', ['get', 'kind'], 'approach']}
          layout={{ visibility: !floor && !trip ? 'visible' : 'none' }}
          paint={{ 'line-color': palette.path, 'line-width': 2.5, 'line-dasharray': [1.5, 1.4] }}
        />
        <Layer
          id="campus-path-targets"
          beforeId={campusAbove.ground}
          type="line"
          filter={['all', ['==', ['get', 'kind'], 'walk-target'], ['<=', ['get', 'level'], ceiling]]}
          paint={{ 'line-opacity': 0, 'line-width': 3 }}
        />
        <Layer
          id="campus-paths"
          beforeId={campusAbove.ground}
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          filter={['all', ['==', ['get', 'kind'], 'walk'], ['<=', ['get', 'level'], ceiling]]}
          paint={{ 'line-color': overlay.grades ? slopeColours.unmeasured : palette.path, 'line-width': 2.5 }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="campus-grades" data={overlay.grades ?? emptyGrades} tolerance={0}>
        <Layer
          id="campus-path-grades"
          beforeId={campusAbove.ground}
          type="line"
          paint={{
            'line-color': [
              'match',
              ['get', 'slope'],
              'gentle',
              slopeColours.gentle,
              'ramp',
              slopeColours.ramp,
              'steep',
              slopeColours.steep,
              'very-steep',
              slopeColours['very-steep'],
              slopeColours.unmeasured,
            ],
            'line-width': 3.5,
          }}
        />
      </GeoJSONSource>
      <FloorLayers
        key={source('unbc-floor')}
        source={source('unbc-floor')}
        beforeId={campusAbove.floor}
        covered={mesh}
        floor={floor}
        plan={plan}
        dark={dark}
        room={overlay.room}
        number={overlay.number}
        fills={overlay.fills}
        route={trip?.floors}
      />
      <GeoJSONSource key={source('campus-journey')} id={source('campus-journey')} data={linework} tolerance={0}>
        <Layer
          id="campus-route-casing"
          beforeId={campusAbove.journey}
          type="line"
          layout={{ visibility: mesh || !floor ? 'none' : 'visible', 'line-cap': 'round', 'line-join': 'round' }}
          paint={{
            'line-width': ['case', ['==', ['get', 'kind'], 'current'], 11, 9],
            'line-color': drawnColour(drawingColours.routeCasing, dark),
          }}
        />
        <Layer
          id="campus-route"
          beforeId={campusAbove.journey}
          type="line"
          layout={{ visibility: mesh ? 'none' : 'visible', 'line-cap': 'round', 'line-join': 'round' }}
          paint={{
            'line-color': [
              'match',
              ['get', 'kind'],
              'indoors',
              floor ? drawnColour(drawingColours.route, dark) : palette.route.indoors,
              'current',
              floor ? drawnColour(drawingColours.current, dark) : palette.route.current,
              palette.route.outdoors,
            ],
            'line-width': ['case', ['==', ['get', 'kind'], 'current'], 7, floor ? 5 : 4],
          }}
        />
        <Layer
          id="campus-route-transition"
          beforeId={campusAbove.journey}
          type="circle"
          layout={{ visibility: mesh ? 'none' : 'visible' }}
          filter={['==', ['get', 'kind'], 'transfer']}
          paint={{
            'circle-color': drawnColour(drawingColours.current, dark),
            'circle-radius': 9,
            'circle-stroke-color': drawnColour(drawingColours.routeCasing, dark),
            'circle-stroke-width': 3,
          }}
        />
      </GeoJSONSource>
      {!mesh ? (
        <MarkLayer
          marks={overlay.marks}
          level={floor?.level}
          chosen={overlay.mark}
          place={overlay.mark || trip || overlay.building ? undefined : target}
          numbers={!trip && !floor ? data.buildings : undefined}
          view={view}
          pick={overlay.pickMark}
        />
      ) : null}
      {!trip && !floor ? <BuildingNumbers buildings={data.buildings} view={view} enter={enter} badge={badge} /> : null}
      {!mesh
        ? badges.map(({ key, at, label, colour, transfer, go }) => (
            <Marker
              key={key}
              id={'unbc-route-' + key}
              lngLat={at}
              // Keep the transfer button clear of the endpoint at the lift.
              offset={[0, transfer ? 32 : 0]}
              accessible
              accessibilityRole={go ? 'button' : 'text'}
              accessibilityLabel={label}
              onPress={go ? () => overlay.transfer({ go }) : undefined}
            >
              <View
                style={{
                  backgroundColor: colour,
                  borderRadius: 16,
                  borderWidth: 1.5,
                  borderColor: drawingColours.label,
                  minWidth: 28,
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                }}
              >
                <Text style={{ color: drawingColours.label, textAlign: 'center', fontSize: 12, fontWeight: '700' }}>
                  {label}
                </Text>
              </View>
            </Marker>
          ))
        : null}
      {!floor && extent?.length && !section ? (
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
      {!mesh && target && !trip && !overlay.building && floor && overlay.number ? (
        <Marker key={overlay.number} id="chosen-room" lngLat={target} anchor="bottom" offset={[0, 8]}>
          <View style={{ alignItems: 'center', gap: 5 }}>
            <View
              style={{
                backgroundColor: drawingColours.selection,
                borderRadius: 15,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderWidth: 2,
                borderColor: drawingColours.label,
                maxWidth: Math.min(275, width - 52),
              }}
            >
              <Text
                numberOfLines={2}
                style={{ color: drawingColours.label, fontWeight: '700', fontSize: 12, textAlign: 'center' }}
              >
                {floor.titles[overlay.number] ?? floor.unlisted[overlay.number]?.name ?? overlay.number}
              </Text>
            </View>
            <View
              style={{
                width: 17,
                height: 17,
                borderRadius: 9,
                backgroundColor: drawingColours.selection,
                borderWidth: 3,
                borderColor: drawingColours.label,
              }}
            />
          </View>
        </Marker>
      ) : !mesh && target && !trip && !overlay.building && !overlay.mark ? (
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
// need React updates. Only the optional comparison canvas subscribes to raw frames.
export function campusCamera() {
  let now: CameraView = { zoom: 15, bearing: 0, pitch: 0 }
  const listeners = new Set<() => void>()
  const frames = new Set<(view: ViewState) => void>()
  return {
    watch(listener: (view: ViewState) => void) {
      frames.add(listener)
      return () => {
        frames.delete(listener)
      }
    },
    snapshot: () => now,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(view: ViewState) {
      frames.forEach((listener) => listener(view))
      const { zoom, bearing, pitch } = view
      const next = { zoom: Math.round(zoom * 20) / 20, bearing: Math.round(bearing), pitch: Math.round(pitch) }
      if (next.zoom === now.zoom && next.bearing === now.bearing && next.pitch === now.pitch) return
      now = next
      listeners.forEach((listener) => listener())
    },
  }
}
export type CampusCamera = ReturnType<typeof campusCamera>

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
          {id === 'P01' ? (
            <SymbolView name={ROW_ICONS.bus} size={16} tintColor={badge.text} />
          ) : (
            <Text style={{ color: badge.text, fontSize: 12, fontWeight: '700' }}>{id}</Text>
          )}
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
