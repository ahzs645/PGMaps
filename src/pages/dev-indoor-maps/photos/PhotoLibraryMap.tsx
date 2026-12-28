/** The photos on the campus map: a dot where each was taken, and a wedge for what it looks at. */
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import {
  IMAGERY_BASEMAPS,
  MapBasemapControl,
  SatelliteImagery,
  type ImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { MapKeyboardPlacement, MapSketchDraft } from '@/components/ui/map-sketch'
import { MapTurnHandle } from '@/components/ui/map-turn-handle'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { useRead } from '@/lib/state/web/hooks'
import { appendSketchPoint, canFinishSketch, removeSketchVertex } from '@/lib/geo/mapSketch'
import { viewerConeFeatures } from '@/lib/geo/viewerCone'
import { CampusRoads } from '../CampusRoads'
import { siteToMap } from '../campusSite'
import { campusSiteAtom } from '../state/web'
import { useDark } from '../useDark'
import {
  levelName,
  placeOf,
  sideOf,
  sides,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoSide,
  type PhotoState,
} from './library'
import type { Picking } from './ThingForm'
import { kinds, pointOf, stateColours as thingColours, thingName, thingStates, type LngLat, type Thing } from './things'
import { whereOf, type Place, type Walk } from './walks'

const stateColours: Record<PhotoState, string> = {
  checked: '#15803d',
  good: '#2563eb',
  rough: '#d97706',
  phone: '#9333ea',
  area: '#6b7280',
  none: '#9ca3af',
}
const sideColours: Record<PhotoSide, string> = { outdoors: '#2563eb', indoors: '#d97706', unknown: '#6b7280' }
/** What the colours on the map and the list can tell: each value's name and colour, and a photo's own value. */
export const colourings = {
  side: { label: 'Indoors or outdoors', names: sides, colours: sideColours, of: sideOf },
  state: { label: 'How well it is placed', names: states, colours: stateColours, of: stateOf },
} satisfies Record<
  string,
  {
    label: string
    names: Record<string, string>
    colours: Record<string, string>
    of: (photo: LibraryPhoto) => string
  }
>
export type Colouring = keyof typeof colourings
/** How far a wedge reaches, metres. A long lens sees further. */
const NEAR = 14
const CHOSEN = 45
/** Pixels from the side of the map within which the chosen photo is brought in. */
const EDGE = 50
const CENTRE: [number, number] = [-122.8138, 53.8925]

const collection = <G extends GeoJSON.Geometry>(features: GeoJSON.Feature<G>[]): GeoJSON.FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features,
})

function Buildings({ dark }: { dark: boolean }) {
  const { data: site } = useRead(campusSiteAtom)
  const data = useMemo(
    () =>
      site &&
      collection(
        site.buildings.map(({ id, parts }) => ({
          type: 'Feature' as const,
          properties: { id },
          geometry: {
            type: 'MultiPolygon' as const,
            coordinates: parts.map((part) => part.map((ring) => ring.map((at) => siteToMap(site, at)))),
          },
        })),
      ),
    [site],
  )
  return (
    data && (
      <MapFillLayer
        data={data}
        layerOrder={8}
        fillColor={dark ? '#334155' : '#e2e2df'}
        fillOpacity={0.9}
        lineColor={dark ? '#64748b' : '#a3a3a0'}
        lineWidth={1}
        interactive={false}
      />
    )
  )
}

function Clicks({ onPlace }: { onPlace: (at: { lng: number; lat: number }) => void }) {
  const { map, isLoaded } = useMap()
  const place = useEffectEvent(onPlace)
  useEffect(() => {
    if (!map || !isLoaded) return
    const click = ({ lngLat }: { lngLat: { lng: number; lat: number } }) => place({ lng: lngLat.lng, lat: lngLat.lat })
    const canvas = map.getCanvas()
    map.on('click', click)
    canvas.style.cursor = 'crosshair'
    return () => {
      map.off('click', click)
      canvas.style.cursor = ''
    }
  }, [map, isLoaded])
  return null
}

/** Brings what was chosen into view, only when it is out of it. */
function Follow({ id, place, zoom }: { id?: string; place?: Place; zoom: number }) {
  const { map, isLoaded } = useMap()
  const at = useEffectEvent(() => place)
  const follow = useEffectEvent(() => {
    const place = id && at()
    if (!map || !place) return
    const box = map.getContainer()
    // On a phone the sheet covers the lower part of the map.
    const sheet = parseFloat(getComputedStyle(box).getPropertyValue('--map-mobile-sheet-visible-height')) || 0
    const high = Math.max(120, box.clientHeight - sheet)
    const { x, y } = map.project([place.lng, place.lat])
    const inView = x > EDGE && x < box.clientWidth - EDGE && y > EDGE && y < high - EDGE
    if (!inView || map.getZoom() < zoom - 1)
      map.easeTo({
        center: [place.lng, place.lat],
        zoom: Math.max(zoom, map.getZoom()),
        offset: [0, (high - box.clientHeight) / 2],
        duration: 500,
      })
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    follow()
    // The map shrinks when the model opens over it.
    map.on('resize', follow)
    return () => void map.off('resize', follow)
  }, [map, isLoaded, id, zoom])
  return null
}

const thingFeature = (thing: Thing, geometry: GeoJSON.Point | GeoJSON.LineString) => ({
  type: 'Feature' as const,
  id: thing.id,
  properties: { id: thing.id, value: thing.state },
  geometry,
})
const thingColour = ['match', ['get', 'value'], ...Object.entries(thingColours).flat(), '#6b7280'] as never

export function PhotoLibraryMap({
  photos,
  walks,
  things,
  urls,
  colouring,
  chosen,
  thing,
  picking,
  locked,
  onChoose,
  onChooseThing,
  onPlace,
  onPlaceThing,
  onLine,
  onTurn,
}: {
  photos: readonly LibraryPhoto[]
  walks: readonly Walk[]
  things: readonly Thing[]
  /** Each photo's small picture. */
  urls: ReadonlyMap<string, string>
  colouring: Colouring
  chosen?: LibraryPhoto
  /** The thing that is open, which may be on no list yet. */
  thing?: Thing
  /** What the next click on the map is for. */
  picking?: Picking
  /** The chosen photo's place is not to be dragged. */
  locked: boolean
  onChoose: (id: string) => void
  onChooseThing: (id: string) => void
  onPlace: (at: Place) => void
  onPlaceThing: (at: Place) => void
  /** A line as it is drawn, and whether it is done. */
  onLine: (points: LngLat[], done: boolean) => void
  onTurn: (bearing: number) => void
}) {
  const placing = !!picking
  const line = picking?.what === 'line' ? picking.points : undefined
  const dark = useDark()
  const [base, setBase] = useState<ImageryBasemap>('map')
  const [turning, setTurning] = useState<number | null>(null)
  const [held, setHeld] = useState<{ lng: number; lat: number }>()
  const { of, colours } = colourings[colouring]
  const { dots, wedges } = useMemo(() => {
    const placed = photos.filter((photo) => placeOf(photo) && photo.id !== chosen?.id)
    return {
      dots: collection(
        placed.map((photo): GeoJSON.Feature<GeoJSON.Point> => {
          const { lng, lat } = placeOf(photo)!
          return {
            type: 'Feature',
            id: photo.id,
            properties: { id: photo.id, value: of(photo) },
            geometry: { type: 'Point', coordinates: [lng, lat] },
          }
        }),
      ),
      wedges: collection(
        placed.flatMap((photo) =>
          photo.camera
            ? viewerConeFeatures({ ...photo.camera, fovDegrees: photo.camera.hfov }, NEAR).features.map((feature) => ({
                ...feature,
                properties: { value: of(photo) },
              }))
            : [],
        ),
      ),
    }
  }, [photos, chosen?.id, of])
  const colour = ['match', ['get', 'value'], ...Object.entries(colours).flat(), stateColours.none] as never
  const byId = useMemo(() => new globalThis.Map(photos.map((photo) => [photo.id, photo])), [photos])
  const ways = useMemo(
    () =>
      collection(
        walks.map(({ id, photos: along }): GeoJSON.Feature<GeoJSON.LineString> => {
          const coordinates = along.map((photo) => {
            const { lng, lat } = whereOf(photo)!
            return [lng, lat]
          })
          return { type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates } }
        }),
      ),
    [walks],
  )
  const open = thing?.id
  const { pins, lines } = useMemo(() => {
    const others = things.filter(({ id }) => id !== open)
    return {
      pins: collection(
        others.flatMap((one) => {
          const at = pointOf(one)
          return at ? [thingFeature(one, { type: 'Point', coordinates: [at.lng, at.lat] })] : []
        }),
      ),
      lines: collection(
        others.flatMap((one) => (one.line ? [thingFeature(one, { type: 'LineString', coordinates: one.line })] : [])),
      ),
    }
  }, [things, open])
  const openLine = useMemo(
    () =>
      collection(thing?.line && !line ? [thingFeature(thing, { type: 'LineString', coordinates: thing.line })] : []),
    [thing, line],
  )
  const thingById = useMemo(() => new globalThis.Map(things.map((one) => [one.id, one])), [things])
  const pin = thing?.at && { lng: thing.at[0], lat: thing.at[1] }
  const own = chosen?.camera
  const camera = useMemo(() => own && { ...own, ...held, bearing: turning ?? own.bearing }, [own, held, turning])
  const place = chosen && (held ?? placeOf(chosen))
  const seen = useMemo(
    () => collection(camera ? viewerConeFeatures({ ...camera, fovDegrees: camera.hfov }, CHOSEN).features : []),
    [camera],
  )
  return (
    <Map
      center={CENTRE}
      zoom={16.2}
      minZoom={12}
      maxZoom={21}
      controls={
        <MapControls position="bottom-right" showCompass>
          <MapBasemapControl choices={IMAGERY_BASEMAPS} value={base} onChange={setBase} />
        </MapControls>
      }
    >
      <SatelliteImagery visible={base === 'satellite'} />
      {base === 'map' && (
        <>
          <CampusRoads dark={dark} real={false} />
          <Buildings dark={dark} />
        </>
      )}
      <MapLineLayer
        data={ways}
        layerOrder={59}
        interactive={false}
        color={dark || base === 'satellite' ? '#e2e8f0' : '#475569'}
        width={1.25}
        opacity={0.6}
      />
      <MapFillLayer
        data={wedges}
        layerOrder={60}
        interactive={false}
        fillColor={colour}
        fillOpacity={0.22}
        lineColor={colour}
        lineWidth={0.75}
      />
      <MapCircleLayer
        // A layer that takes clicks keeps them from the map under it.
        key={placing ? 'still' : 'opens'}
        data={dots}
        layerOrder={61}
        color={colour}
        radius={['interpolate', ['linear'], ['zoom'], 15, 3, 17, 5, 19, 7] as never}
        strokeColor="#ffffff"
        strokeWidth={['interpolate', ['linear'], ['zoom'], 15, 0.75, 18, 1.5] as never}
        hoverHtml={(properties) => {
          const photo = byId.get(String(properties.id))
          if (!photo) return null
          const url = urls.get(photo.id)
          const card = mapTooltipHtml({
            title: photo.title ?? photo.name,
            lines: [[photo.level && levelName(photo.level), states[stateOf(photo)]].filter(Boolean).join(' · ')],
          })
          return url ? card.replace('>', `><img src="${url}" alt="" class="mb-1 max-h-36 max-w-48 rounded" />`) : card
        }}
        onFeatureClick={placing ? undefined : (id) => onChoose(String(id))}
      />
      <MapFillLayer
        data={seen}
        layerOrder={62}
        interactive={false}
        fillColor="#dc2626"
        fillOpacity={0.2}
        lineWidth={0}
      />
      <MapLineLayer data={seen} layerOrder={62} interactive={false} color="#dc2626" width={1.5} />
      <MapLineLayer data={lines} layerOrder={63} interactive={false} color={thingColour} width={3} opacity={0.9} />
      <MapCircleLayer
        key={placing ? 'pins still' : 'pins open'}
        data={pins}
        layerOrder={64}
        pickPriority={1}
        color="#ffffff"
        radius={['interpolate', ['linear'], ['zoom'], 15, 2.5, 17, 4, 19, 5.5] as never}
        strokeColor={thingColour}
        strokeWidth={['interpolate', ['linear'], ['zoom'], 15, 2, 18, 3.5] as never}
        hoverHtml={(properties) => {
          const one = thingById.get(String(properties.id))
          return one
            ? mapTooltipHtml({
                title: thingName(one),
                lines: [[one.title && kinds[one.kind], thingStates[one.state]].filter(Boolean).join(' · ')],
              })
            : null
        }}
        onFeatureClick={placing ? undefined : (id) => onChooseThing(String(id))}
      />
      <MapLineLayer data={openLine} layerOrder={65} interactive={false} color={thingColour} width={5} />
      {thing && pin && !line && (
        <MapMarker key={thing.id} longitude={pin.lng} latitude={pin.lat} draggable onDragEnd={onPlaceThing}>
          <MarkerContent>
            <span
              role="img"
              aria-label="The place of the thing"
              className="block size-6 rounded-full border-[6px] bg-white shadow-md ring-2 ring-white"
              style={{ borderColor: thingColours[thing.state] }}
            />
          </MarkerContent>
        </MapMarker>
      )}
      {line && (
        <MapSketchDraft
          shape="line"
          points={line}
          onAdd={(point) => onLine(appendSketchPoint(line, point), false)}
          onRemoveLast={() => onLine(removeSketchVertex(line), false)}
          onFinish={() => canFinishSketch('line', line) && onLine(line, true)}
        />
      )}
      {chosen && place && (
        <MapMarker
          key={chosen.id}
          longitude={place.lng}
          latitude={place.lat}
          draggable={!locked && !thing}
          onDrag={setHeld}
          onDragEnd={(at) => {
            setHeld(undefined)
            onPlace(at)
          }}
        >
          <MarkerContent>
            <span
              role="img"
              aria-label="The chosen photo’s place"
              className="block size-5 rounded-full border-[3px] border-white bg-red-600 shadow-md"
            />
          </MarkerContent>
        </MapMarker>
      )}
      {camera && !locked && !thing && (
        <MapTurnHandle
          key={chosen!.id + 'turn'}
          origin={camera}
          bearing={chosen!.camera!.bearing}
          lengthMeters={CHOSEN}
          onTurning={setTurning}
          onTurn={onTurn}
        >
          <span
            role="img"
            aria-label="Drag to turn the photo"
            className="block size-4 cursor-grab rounded-full border-2 border-red-600 bg-white shadow"
          />
        </MapTurnHandle>
      )}
      {picking && !line && (
        <>
          <Clicks onPlace={picking.what === 'photo' ? onPlace : onPlaceThing} />
          <MapKeyboardPlacement
            active
            onPlace={([lng, lat]) => (picking.what === 'photo' ? onPlace : onPlaceThing)({ lng, lat })}
          />
        </>
      )}
      <Follow
        id={thing ? 'thing ' + thing.id : chosen?.id}
        place={thing ? pointOf(thing) : place}
        // A bench is put within a metre or two, so nearer than a photo.
        zoom={thing ? 19 : 17}
      />
    </Map>
  )
}
