import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { memo, useMemo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { drawingColours, drawnColour, selectedRoomOpacity } from '@/pages/dev-indoor-maps/presentation'
import { washroomColour } from '@/pages/dev-indoor-maps/mapFloors'
import type { LabelGroup } from '@/pages/dev-indoor-maps/campusMarks'
import { LIFTS_FROM, mapScale, ranksWithout, showsFrom } from '@/pages/dev-indoor-maps/roomLabels'
import { ONLINE_LABEL_FONT } from '../basemap/styles'
import type { NativeFloor, NativeRoute } from './nativeFloor'
import { floorPick, nearbyRooms } from './floorInteractions'

const empty = JSON.stringify({ type: 'FeatureCollection', features: [] })
const scales = [...Object.values(showsFrom), LIFTS_FROM].filter(Number.isFinite).sort((a, b) => b - a)
const scaleAtZero = mapScale(0, 53.89)

/** The rooms by what the map was asked to colour them by, or undefined for what each is for. */
function roomFill(
  floor: NativeFloor | undefined,
  fills: readonly [room: string, fill: string][] | undefined,
  dark: boolean,
): ExpressionSpecification | undefined {
  if (!floor || !fills) return
  // Numbers that share a room share its shape too, and the last one drawn would cover the others.
  const shapes = new Map<string, string>()
  for (const [id, fill] of fills) if (floor.footprints[id]) shapes.set(floor.footprints[id], fill)
  // A room without a figure loses its use's colour, which would read as one. Washrooms keep theirs.
  const rest = [
    'case',
    ['==', ['get', 'colour'], washroomColour],
    ['get', dark ? 'dark' : 'colour'],
    drawnColour(drawingColours.rooms.other, dark),
  ]
  return (shapes.size ? ['match', ['get', 'footprint'], ...[...shapes].flat(), rest] : rest) as ExpressionSpecification
}

/** The chosen floor shares the campus map's camera and style. The same
 * source stays attached across floor and angle changes; another appearance has its own (`campusSource`). */
export const FloorLayers = memo(function FloorLayers({
  source,
  beforeId,
  floor,
  covered,
  dark,
  plan,
  number,
  fills,
  labelsOff,
  room,
  route,
}: {
  source: string
  beforeId: string
  floor?: NativeFloor
  covered: boolean
  dark: boolean
  plan: boolean
  number?: string
  fills?: [room: string, fill: string][]
  labelsOff: ReadonlySet<LabelGroup>
  room(id: string): void
  route?: NativeRoute
}) {
  const colour = (light: string) => drawnColour(light, dark)
  const visibility = covered ? 'none' : 'visible'
  const tint = dark ? 'dark' : 'colour'
  const chosen = number ?? ''
  const near = useMemo(() => (floor && route ? nearbyRooms(floor, route) : undefined), [floor, route])
  const hidden = useMemo(() => new Set([...ranksWithout(labelsOff)].map((rank) => showsFrom[rank])), [labelsOff])
  // More than one directory entry can share the exact same floor polygon.
  const footprint = floor?.footprints[number ?? ''] ?? chosen
  const own: ExpressionSpecification = ['get', tint]
  const fill = useMemo(() => roomFill(floor, fills, dark), [floor, fills, dark])
  const material: ExpressionSpecification = [
    'case',
    ['==', ['get', 'footprint'], footprint],
    ['get', dark ? 'chosenDark' : 'chosen'],
    ...(fill ? [['==', ['get', 'kind'], 'room'], fill] : []),
    own,
  ] as ExpressionSpecification
  return (
    <GeoJSONSource
      id={source}
      data={floor?.source ?? empty}
      tolerance={0}
      maxzoom={20}
      hitbox={{ top: 5, right: 5, bottom: 5, left: 5 }}
      onPress={({ nativeEvent: { features, lngLat } }) => {
        if (!floor || covered) return
        const selected = floorPick(floor, features, [lngLat[0], lngLat[1]])
        if (selected) room(selected)
      }}
    >
      <Layer
        id="unbc-floor-plate"
        beforeId={beforeId}
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'surface']}
        paint={{ 'fill-color': own, 'fill-antialias': false }}
      />
      <Layer
        id="unbc-floor-rooms"
        beforeId={beforeId}
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'room']}
        paint={{ 'fill-color': fill ?? own, 'fill-outline-color': colour(drawingColours.wallSide) }}
      />
      <Layer
        id="unbc-floor-markings"
        beforeId={beforeId}
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'marking']}
        paint={{ 'fill-color': own, 'fill-antialias': false }}
      />
      <Layer
        id="unbc-floor-walls"
        beforeId={beforeId}
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'wall']}
        paint={{ 'fill-color': own, 'fill-outline-color': colour(drawingColours.wallSide) }}
      />
      <Layer
        id="unbc-floor-volumes"
        beforeId={beforeId}
        type="fill-extrusion"
        filter={['all', ['has', 'height'], ['>', ['get', 'height'], 0]]}
        layout={{ visibility: plan ? 'none' : visibility }}
        paint={{
          'fill-extrusion-color': material,
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': 0,
        }}
      />
      <Layer
        id="unbc-plan-selection"
        beforeId={beforeId}
        type="fill"
        layout={{ visibility: plan && !!number ? visibility : 'none' }}
        filter={['all', ['==', ['get', 'kind'], 'room'], ['==', ['get', 'id'], chosen]]}
        paint={{ 'fill-color': '#000000', 'fill-opacity': selectedRoomOpacity }}
      />
      {scales.map((scale) => (
        <Layer
          key={scale}
          id={'unbc-floor-labels-' + scale}
          beforeId={beforeId}
          type="symbol"
          minzoom={scale ? Math.log2(scale / scaleAtZero) : 0}
          filter={[
            'all',
            ['==', ['get', 'scale'], scale],
            ['!=', ['coalesce', ['get', 'id'], 'lift'], chosen],
            near && scale !== 0 && scale !== LIFTS_FROM ? ['in', ['get', 'id'], ['literal', near]] : true,
          ]}
          layout={{
            visibility: hidden.has(scale) ? 'none' : visibility,
            'text-field': ['get', 'text'],
            'text-font': ONLINE_LABEL_FONT,
            'text-size': scale === 0 ? 13 : scale === showsFrom.amenity ? 10 : scale === showsFrom.room ? 11.5 : 11,
            'text-padding': scale === 0 ? 8 : 4,
            'text-max-width': 14,
          }}
          paint={{
            'text-color': [
              'case',
              ['==', ['get', 'unsure'], true],
              colour(drawingColours.liftUnsure),
              colour(scale === LIFTS_FROM ? drawingColours.lift : drawingColours.labelText),
            ],
            'text-halo-color': colour(drawingColours.label),
            'text-halo-width': 2,
          }}
        />
      ))}
    </GeoJSONSource>
  )
})
