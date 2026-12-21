import { memo, useMemo } from 'react'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { drawingColours, drawnColour, selectedRoomOpacity } from '@/pages/dev-indoor-maps/presentation'
import { LIFTS_FROM, mapScale, showsFrom } from '@/pages/dev-indoor-maps/roomLabels'
import { ONLINE_LABEL_FONT } from '../basemap/styles'
import type { NativeFloor, NativeRoute } from './nativeFloor'
import { floorPick, nearbyRooms } from './floorInteractions'

const empty = JSON.stringify({ type: 'FeatureCollection', features: [] })
const scales = [...Object.values(showsFrom), LIFTS_FROM].filter(Number.isFinite).sort((a, b) => b - a)
const scaleAtZero = mapScale(0, 53.89)

/** The chosen floor shares the campus map's camera and style. The same
 * source stays attached across floor, angle and appearance changes. */
export const FloorLayers = memo(function FloorLayers({
  floor,
  covered,
  dark,
  plan,
  number,
  room,
  route,
}: {
  floor?: NativeFloor
  covered: boolean
  dark: boolean
  plan: boolean
  number?: string
  room(id: string): void
  route?: NativeRoute
}) {
  const colour = (light: string) => drawnColour(light, dark)
  const visibility = covered ? 'none' : 'visible'
  const tint = dark ? 'dark' : 'colour'
  const chosen = number ?? ''
  const near = useMemo(() => (floor && route ? nearbyRooms(floor, route) : undefined), [floor, route])
  // More than one directory entry can share the exact same floor polygon.
  const footprint = floor?.footprints[number ?? ''] ?? chosen
  const material: ['case', ['==', ['get', string], string], ['get', string], ['get', string]] = [
    'case',
    ['==', ['get', 'footprint'], footprint],
    ['get', dark ? 'chosenDark' : 'chosen'],
    ['get', tint],
  ]
  return (
    <GeoJSONSource
      id="unbc-floor"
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
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'surface']}
        paint={{ 'fill-color': ['get', tint], 'fill-antialias': false }}
      />
      <Layer
        id="unbc-floor-rooms"
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'room']}
        paint={{ 'fill-color': ['get', tint], 'fill-outline-color': colour(drawingColours.wallSide) }}
      />
      <Layer
        id="unbc-floor-markings"
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'marking']}
        paint={{ 'fill-color': ['get', tint], 'fill-antialias': false }}
      />
      <Layer
        id="unbc-floor-walls"
        type="fill"
        layout={{ visibility }}
        filter={['==', ['get', 'kind'], 'wall']}
        paint={{ 'fill-color': ['get', tint], 'fill-outline-color': colour(drawingColours.wallSide) }}
      />
      <Layer
        id="unbc-floor-volumes"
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
        type="fill"
        layout={{ visibility: plan && !!number ? visibility : 'none' }}
        filter={['all', ['==', ['get', 'kind'], 'room'], ['==', ['get', 'id'], chosen]]}
        paint={{ 'fill-color': '#000000', 'fill-opacity': selectedRoomOpacity }}
      />
      {scales.map((scale) => (
        <Layer
          key={scale}
          id={'unbc-floor-labels-' + scale}
          type="symbol"
          minzoom={scale ? Math.log2(scale / scaleAtZero) : 0}
          filter={[
            'all',
            ['==', ['get', 'scale'], scale],
            ['!=', ['coalesce', ['get', 'id'], 'lift'], chosen],
            near && scale !== 0 && scale !== LIFTS_FROM ? ['in', ['get', 'id'], ['literal', near]] : true,
          ]}
          layout={{
            visibility,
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
