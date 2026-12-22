import type { IndoorPaths } from './indoorPaths'
import { belowToolbar, cameraTop } from './mobileToolbar'
import { doorWalks } from './deckWalk'
import { outdoorRoute, pathCeiling } from './outdoorVisibility'
import { CampusGround, CampusModel } from './CampusModel'
import { approach, sportStop } from './sportCentre'
import rawForestry from './unbc-187629.geojson?raw'
import rawSport from './unbc-187677.geojson?raw'
import type { Map as MapGL } from 'maplibre-gl'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Focus } from 'lucide-react'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import {
  IMAGERY_BASEMAPS,
  MapBasemapControl,
  SatelliteImagery,
  type ImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import type { LocalDraft } from '../dev-georeference/drafts'
import type { Campus, Outline } from './campus'
import { city, cityLines, extent, fitCampus, original, pixel, shellHash } from './alignment'
import { MatchCorners } from './MatchCorners'
import { doorwayLines, initialDraft, type Journey } from './campusJourney'
import { FloorLayers, type FloorPicker, type Storeys } from './FloorLayers'
import { liftBadge, type FloorHit, type OverlayRoute } from './floorOverlay'
import {
  storeyElevation,
  venueFrame,
  venueOf,
  venues,
  type DisplayStorey,
  type Storey,
  type Venue,
  type DoorDisplay,
  type VestibuleMode,
} from './mapFloors'
import type { JourneyFloors } from './tripShape'
import { reviewEntrances, type Entrance } from './entrances'
import type { Walking, Stop, XY } from './walking'
import {
  BuildingNumbers,
  createTrailData,
  groundTraces,
  TraceLines,
  TrailLayers,
  Shelter,
  PathPicker,
  Pin,
  JourneyLayers,
  EntranceLayers,
  type BuildingNumber,
} from './TrailLayers'
import type { Planner } from './TrailPlanner'
import { facilityLegend } from './facilityPalette'
import { IndoorLegend } from './IndoorLegend'
import { slopeLegend } from './campusGround'
import { campusPalette, drawingColours, indoorLegend } from './presentation'
import { headingOf, stepCamera } from './stepCamera'
import { useDark } from './useDark'

const forestry = JSON.parse(rawForestry) as GeoJSON.Feature<GeoJSON.Polygon>
const sport = JSON.parse(rawSport) as GeoJSON.Feature<GeoJSON.Polygon>
const mainRing = city.geometry.coordinates[0]
const sportRing = sport.geometry.coordinates[0]
const venueRings = { main: mainRing, '14': sportRing, '11': forestry.geometry.coordinates[0] }
const bounds = extent([...mainRing, ...sportRing])
const outlines: typeof cityLines = {
  type: 'FeatureCollection',
  features: [
    ...cityLines.features,
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'MultiLineString', coordinates: forestry.geometry.coordinates },
    },
    { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: sport.geometry.coordinates } },
  ],
}
const entry: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: approach } }],
}

/** The two buildings whose numbers do not come from the visitor's drawing. */
const others: BuildingNumber[] = [
  { id: '11', at: [-122.815882, 53.893286], label: 'Explore Building 11' },
  { id: '14', at: [-122.81235, 53.88898], label: 'Explore Building 14' },
]
const TILT = 38

/** Rooms show from here in, and their files are fetched a little before. */
const INSIDE = 16.8
const NEAR = 15.9

/** Where the page asks the map to look. A new object is a new request, even for the same place. */
export type Aim =
  | { at: 'campus' }
  | { at: 'agora' }
  | { at: 'sport' }
  /** Points in the floor's own metres. One point is shown close up; several are fitted. */
  | { at: 'inside'; storey: DisplayStorey; points: XY[]; zoom?: number }
  /** A floor to look at from where the map already is, coming closer only if it has to. */
  | { at: 'floor'; storey: DisplayStorey }

/** The map looks at the ground. A floor above or below it appears farther back or nearer when tilted. */
function onStorey(map: MapGL, center: XY, storey: DisplayStorey, pitch: number, bearing: number): XY {
  const ground = map.queryTerrainElevation(center)
  const rise = ground ? storeyElevation(storey) - ground : 0
  const back = (rise * Math.tan((pitch * Math.PI) / 180)) / 111320
  const way = (bearing * Math.PI) / 180
  return [center[0] + (Math.sin(way) * back) / Math.cos((center[1] * Math.PI) / 180), center[1] + Math.cos(way) * back]
}

/** Moves with the step being followed, its way ahead up the screen (`stepCamera.ts`, as in Field). */
function FollowCamera({ points, storey, flat }: { points?: XY[]; storey?: DisplayStorey; flat: boolean }) {
  const { map, isLoaded } = useMap()
  const pitch = useEffectEvent(() => (flat ? 0 : TILT))
  useEffect(() => {
    if (!map || !isLoaded || !points?.length) return
    const container = map.getContainer()
    const { clientWidth: width, clientHeight: height } = container
    const compact = width < 700
    const { center, zoom, bearing } = stepCamera(
      points,
      {
        width,
        height,
        top: cameraTop(container, compact ? 190 : 110, 0.4),
        bottom: compact ? Math.min(180, height * 0.3) : 60,
        side: 60,
      },
      storey ? { min: INSIDE + 0.3, max: 20 } : { min: 15.5, max: 19.5 },
      headingOf(points) ?? map.getBearing(),
    )
    const tilt = pitch()
    map.easeTo({
      center: storey ? onStorey(map, center, storey, tilt, bearing) : center,
      zoom,
      bearing,
      pitch: tilt,
      duration: 600,
    })
  }, [map, isLoaded, points, storey])
  return null
}

/** Follows the page's requests, and frames the campus again once nothing else is framing the map. */
function CampusCamera({
  aim,
  idle,
  flat,
  drawing,
  fit,
  storeyInView,
}: {
  aim: Aim
  /** Whether a route, the trails or a review has the camera. */
  idle: boolean
  flat: boolean
  drawing: Outline
  fit: ReturnType<typeof fitCampus>
  /** The building whose rooms are on show now, if any. */
  storeyInView?: Venue
}) {
  const { map, isLoaded } = useMap()
  const framed = useRef<{ map: typeof map; aim?: Aim } | null>(null)
  /** The building number nearest the middle of the map. */
  function nearest(): XY {
    const { lng, lat } = map!.getCenter()
    const frame = venueFrame('main', fit)
    const far = (at: XY) => Math.hypot((at[0] - lng) * 0.59, at[1] - lat)
    return drawing.labels
      .map(([, x, , z]): XY => [x / 1000, z / 1000])
      .reduce((a, b) => (far(frame.at(...b)) < far(frame.at(...a)) ? b : a))
  }
  const look = useEffectEvent((first: boolean) => {
    if (!map) return
    const pitch = flat ? 0 : TILT
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    const compact = w < 600
    const duration = first ? 0 : 700
    if (aim.at === 'agora') {
      // Look from the lower court towards the Bookstore, up the curved stair.
      map.easeTo({
        center: fit.forward(pixel(26, 76)),
        zoom: compact ? 17.9 : 18.6,
        bearing: -164,
        pitch: flat ? 0 : 52,
        duration,
      })
      return
    }
    if (aim.at === 'campus' || aim.at === 'sport') {
      const sport = aim.at === 'sport'
      const bearing = sport ? -17 : w > h * 1.2 ? -67 : 0
      const camera = map.cameraForBounds(sport ? extent(sportRing) : bounds, {
        bearing,
        padding: {
          top: cameraTop(map.getContainer(), compact ? 108 : 72, 0.2),
          right: 42,
          bottom: Math.min(compact ? 176 : 74, h * 0.29),
          left: 42,
        },
        maxZoom: sport ? 19 : INSIDE - 0.3,
      })
      if (camera) map.easeTo({ ...camera, bearing, pitch, duration })
      return
    }
    const venue = venueOf(aim.storey)
    if (aim.at === 'floor' && storeyInView === venue) return
    const frame = venueFrame(venue, fit)
    // The main building is too long to show whole; the other two fit.
    const places: XY[] =
      aim.at === 'floor' && venue !== 'main'
        ? venue === '14'
          ? (sportRing as XY[])
          : (forestry.geometry.coordinates[0] as XY[])
        : (aim.at === 'floor' ? [nearest()] : aim.points).map(([x, z]) => frame.at(x, z))
    const bearing = first ? 0 : map.getBearing()
    let zoom = (aim.at === 'inside' && aim.zoom) || (compact ? 18 : 18.6)
    let center = places[0]
    if (places.length > 1) {
      const camera = map.cameraForBounds(extent(places), {
        bearing,
        padding: { top: cameraTop(map.getContainer(), 150, 0.28), left: 55, right: 62, bottom: Math.min(120, h * 0.2) },
        maxZoom: 19.6,
      })
      if (!camera) return
      // Never so far out that the rooms asked for are hidden.
      zoom = Math.max(camera.zoom ?? zoom, aim.at === 'floor' ? INSIDE + 0.1 : 0)
      const c = camera.center as { lng: number; lat: number }
      center = [c.lng, c.lat]
    }
    map.easeTo({ center: onStorey(map, center, aim.storey, pitch, bearing), zoom, bearing, pitch, duration })
  })
  useEffect(() => {
    if (!idle) {
      framed.current = null
      return
    }
    if (!map || !isLoaded || (framed.current?.map === map && framed.current.aim === aim)) return
    const first = framed.current?.map !== map
    framed.current = { map, aim }
    look(first)
  }, [map, isLoaded, aim, idle])
  return null
}

/** Reports whether the map is close enough to see inside, and which building is in the middle of it. */
function InsideWatch({
  aim,
  onChange,
}: {
  aim: Aim
  onChange: (seen: { near: boolean; inside: boolean; venue: Venue }) => void
}) {
  const { map, isLoaded } = useMap()
  const report = useEffectEvent(onChange)
  const destination = useEffectEvent(() => aim.at)
  useEffect(() => {
    if (!map || !isLoaded) return
    let last = { near: false, inside: false, venue: 'main' as Venue }
    let courtyard = false
    // The visitor already reads Floor 1 at startup. Wait for a change of
    // zoom before preparing the map's own floor buffers at the campus scale.
    const initialZoom = map.getZoom()
    const look = () => {
      const zoom = map.getZoom()
      // Returning to the campus starts above the indoor threshold. Keep
      // the walls visible for the whole flight back out of the courtyard.
      const at = destination()
      courtyard = at === 'agora' || (courtyard && at === 'campus' && zoom >= INSIDE - 0.2)
      const { lng, lat } = map.getCenter()
      // Compare squared distances once per vertex. A move fires on every frame of a zoom.
      let venue: Venue = 'main'
      let nearest = Infinity
      for (const id of venues) {
        for (const [x, y] of venueRings[id]) {
          const distance = ((x - lng) * 0.59) ** 2 + (y - lat) ** 2
          if (distance < nearest) {
            nearest = distance
            venue = id
          }
        }
      }
      // A little slack on the way out, so the rooms do not come and go at the edge.
      const next = {
        near: last.near || (!courtyard && zoom >= NEAR && zoom !== initialZoom),
        inside: !courtyard && zoom >= INSIDE - (last.inside ? 0.2 : 0),
        venue,
      }
      if (next.near === last.near && next.inside === last.inside && next.venue === last.venue) return
      last = next
      report(next)
    }
    look()
    map.on('move', look)
    return () => {
      map.off('move', look)
    }
  }, [map, isLoaded])
  return null
}

/** Tips the map when the angle changes, keeping the place on screen. */
function CampusTilt({ flat }: { flat: boolean }) {
  const { map, isLoaded } = useMap()
  const shown = useRef(flat)
  useEffect(() => {
    if (!map || !isLoaded || shown.current === flat) return
    shown.current = flat
    map.easeTo({ pitch: flat ? 0 : TILT, duration: 500 })
  }, [map, isLoaded, flat])
  return null
}

/** The trip on the map: its outdoor part, if any, and its floors. */
export type ShownTrip = Pick<Journey, 'overview'> & { floors: JourneyFloors }
/** Whether rooms are on show, and whose. */
export type Seen = { inside: boolean; venue: Venue; agora?: boolean }

export default function CityMap({
  campus: visitor,
  drawing,
  network,
  flat,
  aim,
  storeys,
  compareFourth,
  steps,
  doors,
  vestibuleMode,
  indoorPaths,
  planner,
  trip,
  review,
  outline,
  editing,
  onFinishMatching,
  activeStep,
  spot,
  onStep,
  outdoorFrom,
  outdoorTo,
  onOutdoor,
  hash,
  chosen,
  onSeen,
  onHit,
  onEnter,
  onLocate,
}: {
  campus: Campus
  drawing: Outline
  network: Walking
  /** Seen from straight above rather than at an angle. */
  flat: boolean
  aim: Aim
  storeys: Storeys
  compareFourth: boolean
  /** The lecture theatres' steps instead of a flat floor. */
  steps: boolean
  doors: DoorDisplay
  vestibuleMode: VestibuleMode
  indoorPaths?: IndoorPaths
  planner?: Planner
  trip?: ShownTrip
  review?: Entrance
  outline: boolean
  editing: boolean
  onFinishMatching: (saved: boolean) => void
  activeStep?: number
  /** The place on the trip's walk that its profile points at. */
  spot?: XY
  onStep: (i?: number) => void
  outdoorFrom?: Stop
  outdoorTo?: Stop
  onOutdoor: (stop: Stop) => void
  hash: string
  /** The room being looked at, on whichever floor. */
  chosen?: { storey: Storey; id: string; name: string; at: XY }
  onSeen: (seen: Seen) => void
  onHit: (hit: FloorHit) => void
  onEnter: (id: string) => void
  onLocate: () => void
}) {
  const [saved, setSaved] = useState(initialDraft)
  const [base, setBase] = useState<ImageryBasemap>('map')
  const [seen, setSeen] = useState<{ near: boolean; inside: boolean; venue: Venue }>({
    near: false,
    inside: false,
    venue: 'main',
  })
  const [covered, setCovered] = useState<DisplayStorey>()
  const [refit, setRefit] = useState<{ from: Aim; aim: Aim }>()
  const floors = useRef<FloorPicker>(null)
  const standing = useRef<Float32Array | undefined>(undefined)
  const keepStanding = useCallback((vertices?: Float32Array) => {
    standing.current = vertices
  }, [])
  const project = saved.draft?.project ?? original
  const fit = useMemo(() => fitCampus(project), [project])
  const overview = trip?.overview
  const campus = !planner && !overview && !review
  const deckFit = campus && !outline ? fit : undefined
  const data = useMemo(
    () => createTrailData(network, planner?.slopes?.steepest, deckFit),
    [network, planner?.slopes, deckFit],
  )
  const paths = useMemo(() => {
    try {
      const rows = reviewEntrances({ ...visitor, network }, fit)
      return {
        doorways: doorwayLines(rows, network, data.upperWalk?.pin),
        walks: data.upperWalk && doorWalks(rows, network, data.upperWalk),
      }
    } catch {
      // An invalid alignment still permits inspecting the original trail data.
      return undefined
    }
  }, [visitor, network, fit, data.upperWalk])
  const doorways = paths?.doorways
  const sportFocus = aim.at === 'sport'
  // Fitting the campus again from the map's own button holds until the page asks for something else.
  const looking = refit?.from === aim ? refit.aim : aim
  const agora = looking.at === 'agora' && campus && !trip
  const leave = activeStep === undefined ? undefined : trip?.floors.steps[activeStep]
  const arrival = leave?.arrival
  const step = arrival && storeys[venueOf(arrival.storey)] === arrival.storey ? arrival : leave
  // A trip that stays indoors is drawn on its floors however far out the map has to go to show it.
  const inside =
    !planner && !review && !sportFocus && !agora && !outline && (seen.inside || (!!trip && !overview) || !!step)
  const outside = useMemo(
    () =>
      overview && outdoorRoute(overview, inside ? storeys : undefined, activeStep, inside ? (covered ?? null) : null),
    [overview, inside, storeys, activeStep, covered],
  )
  const walks = inside && !trip ? paths?.walks : undefined
  // Once the floor is opaque, 3D strips replace the final ground strokes.
  // A floor change only switches the visibility filter on the same sources.
  const modeled = covered ? walks : undefined
  const working = useMemo(() => {
    if (!modeled) return data.working
    const hidden = new globalThis.Map<string, unknown>(data.upperWalk?.segments)
    for (const walk of modeled) for (const id of walk.edges ?? []) hidden.set(id, true)
    return groundTraces(network, data.levels, hidden)
  }, [data, network, modeled])
  const filter = useMemo(
    () => (inside && covered ? ['<=', ['get', 'level'], pathCeiling(covered)] : undefined),
    [inside, covered],
  )
  const traces = { ...data, working, filter }
  const numbered = campus && !trip && !chosen && !inside && !sportFocus && !outline
  const numbers = useMemo<BuildingNumber[]>(
    () => [
      ...drawing.labels.map(([id, x, , z]) => ({
        id,
        // The original 07 point sits on the outside steps. Label the Agora
        // roof beside them, keeping the visitor's indoor camera target.
        at: fit.forward(id === '07' ? pixel(-8, 71) : pixel(x / 1000, z / 1000)),
        label: 'Enter building ' + id,
      })),
      ...others,
    ],
    [drawing, fit],
  )
  const numbersAt = useMemo(() => numbers.map((n) => n.at), [numbers])
  const venue = step ? venueOf(step.storey) : seen.venue
  useEffect(() => {
    onSeen({ inside, venue, agora })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page's setter; only what is seen matters
  }, [inside, venue, agora])
  const dark = useDark()
  const palette = campusPalette(dark)
  const drawn = new Set<string>()
  if (campus && !outline) for (const id of ['building', 'path']) drawn.add(id)
  const showDoorways = doorways && ((campus && !inside && !outline && !trip && !sportFocus) || planner?.mode === 'walk')
  if (showDoorways) drawn.add('approach')
  const sloped = planner?.mode === 'walk' && planner.access.slope && !!planner.slopes
  if (planner && !sloped) drawn.add('path')
  if (review) for (const id of ['path', 'route-outdoors']) drawn.add(id)
  if (overview && outside) {
    drawn.add('path')
    if (outside.joins.length || outside.paths.some((path) => path.length > 1)) drawn.add('route-outdoors')
    if (
      inside
        ? [...trip.floors.stretches, ...trip.floors.thresholds].some((s) => s.storey === storeys[venue])
        : overview.indoor.length
    )
      drawn.add('route-indoors')
    if (outside.section?.length || (inside && step?.storey === storeys[venue])) drawn.add('route-current')
  }
  const onFloors = (overview ? ['route-outdoors', 'route-indoors', 'route-current'] : []).filter((id) => drawn.has(id))
  const route = useMemo<OverlayRoute | undefined>(
    () =>
      trip && {
        floors: trip.floors,
        joins: outside?.joins,
        step: activeStep,
        colour: trip.overview
          ? campusPalette(dark).route.indoors
          : dark
            ? campusPalette(true).route.outdoors
            : drawingColours.route,
        current: campusPalette(dark).route.current,
      },
    [trip, outside, activeStep, dark],
  )
  const stepPoints = useMemo(() => {
    if (!step) return undefined
    const frame = venueFrame(venueOf(step.storey), fit)
    return step.points.map(([x, z]) => frame.at(x, z))
  }, [step, fit])
  const campusLegend = [
    ...(sloped ? slopeLegend() : []),
    ...indoorLegend('campus', { dark, route: true }).filter((entry) => drawn.has(entry.id)),
  ]
  const roomLegend = indoorLegend(flat ? 'plan' : '3d', {
    dark,
    route: !!trip && !overview,
    facility: venue !== 'main',
    lockers: storeys[venue] === '1',
  }).filter((entry) => entry.id !== 'route-current' || activeStep !== undefined)
  if (venue !== 'main') roomLegend.splice(1, 0, ...facilityLegend(storeys[venue], dark))
  const floorSwatch: Record<string, string | undefined> = {
    ...liftBadge,
    route: route?.colour,
    'route-current': route?.current,
  }
  const legend = inside
    ? [
        ...roomLegend.map((e) => (floorSwatch[e.id] ? { ...e, colour: floorSwatch[e.id]! } : e)),
        ...campusLegend.filter((e) => onFloors.includes(e.id)),
      ]
    : campusLegend
  function apply(draft: LocalDraft) {
    setSaved({ draft, warning: '' })
    onFinishMatching(true)
    fitCampusAgain()
  }
  function fitCampusAgain() {
    setRefit({ from: aim, aim: { at: sportFocus ? 'sport' : 'campus' } })
  }
  if (hash !== shellHash)
    return (
      <div className="absolute inset-0 grid place-items-center bg-background p-6">
        <InlineAlert title="Check campus alignment" tone="warning">
          The visitor drawing has changed. Check its corners against the City outline before showing it on the map.
        </InlineAlert>
      </div>
    )
  const target = chosen && venueFrame(venueOf(chosen.storey), fit).at(...chosen.at)
  return (
    <div
      className="absolute inset-0 bg-muted"
      data-testid="unbc-city-map"
      data-inside={inside}
      data-covered={covered === storeys.main}
      data-storey={storeys[venue]}
    >
      <Map
        center={fit.forward(pixel(0, 0))}
        zoom={16}
        maxZoom={21}
        controls={
          <MapControls
            position="bottom-right"
            showCompass
            draggableCompass
            // On a phone a followed step's card stands here.
            className={activeStep === undefined ? undefined : 'max-sm:hidden'}
          >
            {/* The picker opens downwards. Keep its choices above the legend and phone sheet. */}
            <div className="order-first">
              <MapBasemapControl choices={IMAGERY_BASEMAPS} value={base} onChange={setBase} />
            </div>
          </MapControls>
        }
        canvasContextAttributes={{ antialias: true }}
      >
        {/* Keep relief shading in Paths and slopes. Toggling it on indoor
            zooms also reloads elevation tiles at every floor transition. */}
        <CampusGround shaded={base === 'map' && !!planner} dark={dark} />
        <SatelliteImagery visible={base === 'satellite'} />
        {/* Before the views that frame a route, whose own camera move then has the last word. */}
        <CampusTilt flat={flat || outline} />
        <InsideWatch aim={looking} onChange={setSeen} />
        <CampusCamera
          aim={looking}
          idle={campus && activeStep === undefined}
          flat={flat || outline}
          drawing={drawing}
          fit={fit}
          storeyInView={inside ? venue : undefined}
        />
        {activeStep !== undefined && (
          <FollowCamera points={stepPoints ?? outside?.section} storey={step && storeys[venue]} flat={flat} />
        )}
        {((campus && !outline) || (planner && !flat)) && (
          <CampusModel
            fit={fit}
            floors={floors}
            onStanding={keepStanding}
            dark={dark && base === 'map'}
            upperWalk={data.upperWalk}
            walks={walks}
          />
        )}
        {(seen.near || inside) && (
          <FloorLayers
            ref={floors}
            standing={standing}
            campus={visitor}
            fit={fit}
            dark={dark}
            storeys={storeys}
            compareFourth={compareFourth}
            shown={inside}
            steps={steps}
            doors={doors}
            vestibuleMode={vestibuleMode}
            indoorPaths={indoorPaths}
            route={route}
            selected={chosen && { storey: chosen.storey, id: chosen.id, x: chosen.at[0], z: chosen.at[1] }}
            onHit={onHit}
            onCover={setCovered}
          />
        )}
        {review ? (
          <EntranceLayers pitch={flat ? 0 : TILT} trails={data} entrance={review} open={onLocate} />
        ) : planner ? (
          <TrailLayers pitch={flat ? 0 : TILT} data={data} plan={planner} />
        ) : overview && trip && outside ? (
          <JourneyLayers
            pitch={flat ? 0 : TILT}
            trails={traces}
            overview={overview}
            outside={outside}
            activeStep={activeStep}
            ends={{ start: !!trip.floors.start, end: !!trip.floors.end }}
            inside={inside}
            spot={spot}
            onStep={onStep}
          />
        ) : null}
        {!campus && (
          <MapLineLayer
            data={outlines}
            layerOrder={10}
            color={base === 'satellite' ? '#ffffff' : palette.buildingOutline}
            width={1.5}
            opacity={0.8}
            interactive={false}
          />
        )}
        {showDoorways && (
          <MapLineLayer
            data={doorways}
            layerOrder={23}
            color={palette.path}
            width={2.5}
            dashArray={[1.5, 1.4]}
            interactive={false}
            sourceTolerance={0}
          />
        )}
        {campus && outline && <MapLineLayer data={outlines} color="#ffbf36" width={3} interactive={false} />}
        {numbered && <BuildingNumbers numbers={numbers} onEnter={onEnter} />}
        {campus && sportFocus && (
          <>
            <MapLineLayer data={entry} layerOrder={35} color={palette.route.outdoors} width={5} interactive={false} />
            <MapMarker longitude={sportStop.coordinate[0]} latitude={sportStop.coordinate[1]} anchor="bottom">
              <MarkerContent>
                <Button
                  variant="outline"
                  size="xs"
                  className="border-orange-500 shadow"
                  onClick={() => onOutdoor(sportStop)}
                >
                  14-200 · Entrance
                </Button>
              </MarkerContent>
            </MapMarker>
          </>
        )}
        {campus && !outline && (
          <>
            <TraceLines data={traces} dim />
            <PathPicker data={traces} pick={onOutdoor} covered={(at) => !!floors.current?.covers(at)} />
            {outdoorFrom?.id !== 'P01' && outdoorTo?.id !== 'P01' && (
              <Shelter data={data} pick={() => onOutdoor(data.shelter)} avoid={numbered ? numbersAt : undefined} />
            )}
            {/* A trip within a facility has no outdoor overview. Both stops
                share the entrance on the trail graph, but the floor draws
                its own pins at the actual ends of the corridor route. */}
            {outdoorFrom && !(inside && trip?.floors.start) && (
              <Pin label="A" coordinate={data.upperWalk?.pin(outdoorFrom) ?? outdoorFrom.coordinate} />
            )}
            {outdoorTo && !(inside && trip?.floors.end) && (
              <Pin label="B" coordinate={data.upperWalk?.pin(outdoorTo) ?? outdoorTo.coordinate} />
            )}
          </>
        )}
        {campus && !trip && !inside && chosen && target && (
          <MapMarker longitude={target[0]} latitude={target[1]}>
            <MarkerContent>
              <Button size="sm" onClick={onLocate}>
                Go inside · {chosen.name}
              </Button>
            </MarkerContent>
          </MapMarker>
        )}
        {/* A followed step's cards take its place. */}
        {activeStep === undefined && <IndoorLegend entries={legend} />}
      </Map>
      {campus && !trip && (
        <div style={belowToolbar} className="absolute left-3 top-16 flex flex-wrap items-center gap-2" data-map-chrome>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={sportFocus ? 'Fit Sport Centre' : 'Fit campus'}
            onClick={fitCampusAgain}
          >
            <Focus />
          </Button>
          {saved.warning && <InlineAlert tone="warning" title={saved.warning} />}
        </div>
      )}
      {editing && campus && (
        <MatchCorners
          drawing={drawing}
          project={project}
          revision={saved.draft?.revision ?? null}
          onApply={apply}
          onClose={() => onFinishMatching(false)}
        />
      )}
    </div>
  )
}
