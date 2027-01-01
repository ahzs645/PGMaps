import { cn } from '@/lib/utils'
import type { AccessView } from './AccessEditLayers'
import { shutColour } from './drawShut'
import { ShutEntrances } from './ShutEntrances'
import type { ShutPlace } from './shutPlaces'
import type { IndoorPaths } from './indoorPaths'
import { belowToolbar, cameraTop, SHORT } from './mobileToolbar'
import { deckWalk, doorWalks, type DeckWalk } from './deckWalk'
import type { EditorMapView } from './editorMapView'
import { campusFlight, type CampusFlight } from './campusFlight'
import { outdoorRoute, pathsShown } from './outdoorVisibility'
import type { Theatre } from './hallFrames'
import { BuildingLookChoice } from './BuildingLookChoice'
import { StandingChoice } from './StandingChoice'
import { PlanDrawingChoice } from './drawing/PlanDrawingChoice'
import { usePlanDrawing } from './drawing/usePlanDrawing'
import { GateOnMap } from './GateChoice'
import { gatedFloors } from './gates'
import { TheatreChoice } from './TheatreSeats'
import { CampusGround, CampusModel } from './CampusModel'
import { LOWEST_ROAD } from './creekNames'
import { campusThen, PLANNED } from './campusHistory'
import { stallColours } from './groundLook'
import { historyColours } from './historyColours'
import type { HistoryRead } from './state/history'
import { approach, sportStop } from './sportCentre'
import rawForestry from './unbc-187629.geojson?raw'
import rawSport from './unbc-187677.geojson?raw'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAtomValue } from '@effect/atom-react'
import { Navigation } from 'lucide-react'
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
import type { ClosedArea } from './campusRules'
import { AreaCard, OutdoorAreas, PlaceCard } from './ClosedAreaLayers'
import { areaColour, areaWords } from './closedAreaView'
import { labelRoom } from './markLayout'
import { OutdoorMarks } from './OutdoorMarks'
import { CampusBuildings } from './CampusBuildings'
import { CampusRoads } from './CampusRoads'
import { ParkingStalls } from './ParkingStalls.tsx'
import { StallNumbers } from './StallNumbers'
import { city, cityLines, extent, fitCampus, original, pixel, shellHash } from './alignment'
import { MatchCorners } from './MatchCorners'
import { doorwayLines, initialDraft, type Journey } from './campusJourney'
import { FloorLayers, type FloorPicker, type Storeys, type WholeBuildings } from './FloorLayers'
import { FitButton, FitSlot } from './FitButton'
import { fenceThing, type FencedArea } from './fencePieces'
import { isBump } from './bumpPieces'
import { marksOfYear, markThings } from './markThings'
import { sceneryThings } from './sceneryPieces'
import { signThing, stands } from './signPieces'
import { STANDING_SINCE, standingPieces } from './standing'
import { treeThing } from './treePieces'
import { buildingLookAtom } from './state/buildingLook'
import { labelsOffAtom } from './state/mapLabels'
import { fencesShownAtom, signsShownAtom, treesShownAtom, useTrees } from './state/standing'
import { liftBadge, type FloorHit, type OverlayRoute } from './floorOverlay'
import {
  storeyRise,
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
import { BuildingNumbers, type BuildingNumber } from './BuildingNumbers'
import {
  createTrailData,
  groundTraces,
  TraceLines,
  TrailLayers,
  Shelter,
  PathPicker,
  Pin,
  JourneyLayers,
  EntranceLayers,
} from './TrailLayers'
import type { Planner } from './TrailPlanner'
import {
  groupColour,
  groupIds,
  markGroups,
  markKinds,
  onFloor,
  type CampusMark,
  type LabelGroup,
  type MarkGroup,
} from './campusMarks'
import type { StatPoint } from './campusStatsTypes'
import type { DistanceClasses, RoomTint } from './campusStatsView'
import { facilityLegend } from './facilityPalette'
import { IndoorLegend } from './IndoorLegend'
import { slopeLegend } from './campusGround'
import { campusPalette, drawingColours, indoorLegend, type IndoorLegendEntry } from './presentation'
import { mapScale, ranksWithout, type RoomLabel } from './roomLabels'
import { snowLegend } from './snow'
import { useIndoorMaterials } from './state/buildingLook'
import { floorStepZoom, guideColumn, headingOf, stepCamera } from './stepCamera'
import { useDark } from './useDark'

const PlaceEditLayers = lazy(() => import('./PlaceEditLayers'))
const HistoryLayers = lazy(() => import('./CampusHistory.tsx').then((m) => ({ default: m.HistoryLayers })))
const HistoryTimeline = lazy(() => import('./CampusHistory.tsx').then((m) => ({ default: m.HistoryTimeline })))
const EditorMapTools = lazy(() => import('./editor/EditorMapTools'))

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
/** Low enough to see a building's walls. */
const BESIDE = 62

/** Rooms show from here in, and their files are fetched a little before. */
const INSIDE = 16.8
const NEAR = 15.9
/** Nothing here is wider than the paths, which a phone with its panel half open fits at 12.8. */
const FARTHEST = 12
/** How solid our own floor is under UNBC's drawing of it. */
const PALE_FLOOR = 0.4

/** Where the page asks the map to look. A new object is a new request, even for the same place. */
export type Aim =
  | { at: 'campus' }
  | { at: 'agora' }
  /** The buildings with their roofs and walls on, however close. One of them, or from where the map already is. */
  | { at: 'outside'; building?: string }
  | { at: 'sport' }
  /** Points in the floor's own metres. One point is shown close up; several are fitted. */
  | { at: 'inside'; storey: DisplayStorey; points: XY[]; zoom?: number }
  /** A floor to look at from where the map already is, coming closer only if it has to. */
  | { at: 'floor'; storey: DisplayStorey }
  /** A place outdoors, as longitude and latitude. */
  | { at: 'ground'; point: XY }

/** The map looks at the ground. A floor above or below it appears farther back or nearer when tilted. */
function onStorey(center: XY, rise: number, pitch: number, bearing: number): XY {
  const back = (rise * Math.tan((pitch * Math.PI) / 180)) / 111320
  const way = (bearing * Math.PI) / 180
  return [center[0] + (Math.sin(way) * back) / Math.cos((center[1] * Math.PI) / 180), center[1] + Math.cos(way) * back]
}

/** Moves with the step being followed, its way ahead up the screen (`stepCamera.ts`, as in Field). */
function FollowCamera({
  points,
  storey,
  flat,
  flight,
}: {
  points?: XY[]
  storey?: DisplayStorey
  flat: boolean
  flight: CampusFlight
}) {
  const { map, isLoaded } = useMap()
  const above = useEffectEvent(() => flat)
  // A visitor who panned away keeps their view until they ask to return or change steps.
  const [left, setLeft] = useState<readonly XY[]>()
  useEffect(() => {
    if (!map || !isLoaded || !points?.length || left === points) return
    const heading = headingOf(points) ?? map.getBearing()
    const container = map.getContainer()
    let width: number, height: number
    const step = (flat: boolean) => {
      width = container.clientWidth
      height = container.clientHeight
      const compact = width < 700
      // On a phone held sideways the cards stand to the left of the map, not over and under it.
      const beside = window.matchMedia(SHORT).matches ? guideColumn(width, height) : 0
      const { center, zoom, bearing } = stepCamera(
        points,
        {
          width,
          left: beside,
          height,
          // Clear of the cards, which fill a phone's width.
          top: beside ? 40 : cameraTop(container, compact ? 150 : 110, 0.4),
          bottom: beside ? 40 : compact ? Math.min(190, height * 0.3) : 60,
          side: beside ? 40 : 60,
        },
        storey ? { min: INSIDE + 0.3, max: 20 } : { min: 15.5, max: 19.5 },
        heading,
      )
      const pitch = flat ? 0 : TILT
      if (!storey) return { center, zoom, bearing, pitch }
      const rise = storeyRise(storey, map.queryTerrainElevation(center) ?? 0)
      const risePixels = rise * mapScale(zoom, center[1])
      return {
        center: onStorey(center, rise, pitch, bearing),
        zoom: Math.max(INSIDE + 0.3, floorStepZoom(zoom, risePixels, height, pitch, map.getVerticalFieldOfView())),
        bearing,
        pitch,
      }
    }
    const leave = (event: object) => {
      if ('originalEvent' in event && event.originalEvent) setLeft(points)
    }
    // CampusTilt refits a move in progress. A settled step also needs to follow the actual map
    // dimensions when the cards move to one side, including on a split screen without a rotation.
    const resized = () => {
      if (container.clientWidth !== width || container.clientHeight !== height) flight.start(map, step, above(), 0)
    }
    flight.start(map, step, above(), 600)
    map.on('movestart', leave)
    map.on('resize', resized)
    return () => {
      map.off('movestart', leave)
      map.off('resize', resized)
    }
  }, [map, isLoaded, points, storey, flight, left])
  if (!points || left !== points) return null
  return (
    <Button
      size="sm"
      variant="outline"
      touchSize="lg"
      data-map-chrome
      className={cn(
        'absolute left-1/2 z-10 -translate-x-1/2 rounded-full shadow-md',
        'bottom-[calc(min(14rem,40%+1rem)+env(safe-area-inset-bottom))]',
        // In the shortest portrait view the cards use up to 28% and 40%, leaving the middle at 44%.
        '[@media(max-height:500px)_and_(max-width:467px)]:bottom-[56%]',
        '[@media(max-height:500px)_and_(max-width:467px)]:translate-y-1/2',
        '[@media(max-height:500px)_and_(min-width:468px)]:bottom-[calc(1rem+env(safe-area-inset-bottom))]',
        // The landscape column is fixed in CSS pixels. Text can grow independently of it.
        '[@media(max-height:500px)_and_(min-width:468px)]:left-[calc(50%+144px)]',
        '[@media(max-height:500px)_and_(min-width:468px)]:max-w-[calc(100%-304px)]',
        '[@media(max-height:500px)]:w-max [@media(max-height:500px)]:whitespace-normal [@media(max-height:500px)]:px-1',
      )}
      onClick={() => setLeft(undefined)}
    >
      <Navigation /> Back to this step
    </Button>
  )
}

/** Follows the page's requests, and frames the campus again once nothing else is framing the map. */
function CampusCamera({
  aim,
  idle,
  flat,
  drawing,
  fit,
  numbers,
  storeyInView,
  flight,
  onFramed,
}: {
  aim: Aim
  /** Whether a route, the trails or a review has the camera. */
  idle: boolean
  flat: boolean
  drawing: Outline
  fit: ReturnType<typeof fitCampus>
  /** Where each building's number stands. */
  numbers: readonly BuildingNumber[]
  /** The building whose rooms are on show now, if any. */
  storeyInView?: Venue
  flight: CampusFlight
  /** The map has left the view it was made with. */
  onFramed: () => void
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
    const container = map.getContainer()
    const { clientWidth: w, clientHeight: h } = container
    const compact = w < 600
    // Each is worked out again if the angle or the map's size changes on the way.
    const go = (to: Parameters<CampusFlight['start']>[1]) => flight.start(map, to, flat, first ? 0 : 700)
    if (aim.at === 'agora') {
      // Look from the lower court towards the Bookstore, up the curved stair.
      go((flat) => ({
        center: fit.forward(pixel(26, 76)),
        zoom: compact ? 17.9 : 18.6,
        bearing: -164,
        pitch: flat ? 0 : 52,
      }))
      return
    }
    if (aim.at === 'outside') {
      const building = numbers.find(({ id }) => id === aim.building)
      const { lng, lat } = map.getCenter()
      const bearing = first ? 0 : map.getBearing()
      go((flat) => ({
        center: building?.at ?? [lng, lat],
        zoom: building || first ? (compact ? 17.4 : 18.1) : Math.max(map.getZoom(), INSIDE + 0.2),
        bearing,
        pitch: flat ? 0 : BESIDE,
        offset: [0, compact ? cameraTop(container, 108, 0.2) / 2 : 0],
      }))
      return
    }
    if (aim.at === 'campus' || aim.at === 'sport') {
      const sport = aim.at === 'sport'
      const bearing = sport ? -17 : w > h * 1.2 ? -67 : 0
      go((flat) => {
        const camera = map.cameraForBounds(sport ? extent(sportRing) : bounds, {
          bearing,
          padding: {
            top: cameraTop(container, compact ? 108 : 72, 0.2),
            right: 42,
            bottom: Math.min(compact ? 176 : 74, container.clientHeight * 0.29),
            left: 42,
          },
          maxZoom: sport ? 19 : INSIDE - 0.3,
        })
        return camera && { ...camera, bearing, pitch: flat ? 0 : TILT }
      })
      return
    }
    if (aim.at === 'ground') {
      const { point } = aim
      const bearing = first ? 0 : map.getBearing()
      go((flat) => ({
        center: point,
        zoom: Math.max(map.getZoom(), compact ? 18 : 18.6),
        bearing,
        pitch: flat ? 0 : TILT,
        offset: [0, compact ? cameraTop(container, 108, 0.2) / 2 : 0],
      }))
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
    const { storey } = aim
    const close = (aim.at === 'inside' && aim.zoom) || (compact ? 18 : 18.6)
    go((flat) => {
      const pitch = flat ? 0 : TILT
      const at = (center: XY, zoom: number) => ({
        center: onStorey(center, storeyRise(storey, map.queryTerrainElevation(center) ?? 0), pitch, bearing),
        zoom,
        bearing,
        pitch,
      })
      // A phone's toolbar and buttons cover the top of the map: one place goes in the middle of the rest.
      if (places.length === 1)
        return { ...at(places[0], close), offset: [0, compact ? cameraTop(container, 108, 0.2) / 2 : 0] }
      const { clientHeight } = container
      const camera = map.cameraForBounds(extent(places), {
        bearing,
        padding: {
          top: cameraTop(container, 150, 0.28),
          left: 55,
          right: 62,
          bottom: Math.min(120, clientHeight * 0.2),
        },
        maxZoom: 19.6,
      })
      if (!camera) return undefined
      const c = camera.center as { lng: number; lat: number }
      // Never so far out that the rooms asked for are hidden.
      return at([c.lng, c.lat], Math.max(camera.zoom ?? close, aim.at === 'floor' ? INSIDE + 0.1 : 0))
    })
  })
  const settled = useEffectEvent(onFramed)
  useEffect(() => {
    if (!idle) {
      framed.current = null
      return
    }
    if (!map || !isLoaded || (framed.current?.map === map && framed.current.aim === aim)) return
    const first = framed.current?.map !== map
    framed.current = { map, aim }
    look(first)
    if (first) settled()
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
      courtyard = at === 'agora' || at === 'outside' || (courtyard && at === 'campus' && zoom >= INSIDE - 0.2)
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

/** Tips the map when the angle changes, keeping the place on screen or on the way to it. */
function CampusTilt({ flat, flight }: { flat: boolean; flight: CampusFlight }) {
  const { map, isLoaded } = useMap()
  const shown = useRef(flat)
  useEffect(() => {
    if (!map || !isLoaded) return
    const ended = (event: object) => flight.ended(event)
    // A phone's sheet opens or closes with many of these moves, and the map changes size under them.
    const resized = () => flight.again(map)
    map.on('moveend', ended)
    map.on('resize', resized)
    return () => {
      map.off('moveend', ended)
      map.off('resize', resized)
    }
  }, [map, isLoaded, flight])
  useEffect(() => {
    if (!map || !isLoaded || shown.current === flat) return
    shown.current = flat
    if (!flight.again(map, { flat, atLeast: 500 })) map.easeTo({ pitch: flat ? 0 : TILT, duration: 500 })
  }, [map, isLoaded, flat, flight])
  return null
}

/** Walking statistics on the map: rooms coloured by distance, and a click anywhere on a floor. */
export interface ShownStats {
  tint?: RoomTint
  classes?: DistanceClasses
  /** Some rooms have no walk to one. */
  missed?: boolean
  /** Names the legend while the rooms are coloured. */
  title: string
  onPoint: (point: StatPoint, room?: string) => void
}
/** The trip on the map: its outdoor part, if any, and its floors. */
export type ShownTrip = Partial<Pick<Journey, 'overview'>> & { floors: JourneyFloors }
/** Whether rooms are on show, and whose. */
export type Seen = {
  inside: boolean
  venue: Venue
  agora?: boolean
  outside?: boolean
  /** The map is close enough for a floor, whether or not one is open. */
  close?: boolean
}

const noAreas: readonly ClosedArea[] = []
const noSigns: readonly CampusMark[] = []
const noFences: readonly FencedArea[] = []
const nothingShut: readonly ShutPlace[] = []
const noLabels: ReadonlySet<LabelGroup> = new Set()
/** While the buildings are off, a floor has none to stay behind. */
const noneWhole: { readonly current: WholeBuildings } = { current: {} }
/** The access editor's own drawings and taps, over whatever part of campus is on show. */
export interface AccessOnMap {
  layers: (view: AccessView) => ReactNode
  /** The badge of something shut was tapped. */
  onTap: (id: string) => void
}

/** The same deck for as long as the lines on it are the same: with another one the whole model is built again. */
function useSameDeck(deck?: DeckWalk) {
  const key = useMemo(() => deck && JSON.stringify([deck.approaches, ...deck.segments]), [deck])
  const [kept, setKept] = useState({ key, deck })
  if (kept.key === key) return kept.deck
  setKept({ key, deck })
  return deck
}

export default function CityMap({
  campus: visitor,
  drawing,
  network,
  flat,
  aim,
  storeys,
  compareFourth,
  theatre,
  doors,
  vestibuleMode,
  indoorPaths,
  outdoorPaths,
  planner,
  pathEditor,
  planEditor,
  pathView,
  editorView,
  past,
  trip,
  stats,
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
  named,
  tint = stats?.tint,
  tintKey,
  buildingNotes,
  marks: allMarks,
  chosenMark,
  onMark,
  placeEditor,
  signs = noSigns,
  fences = noFences,
  areas = noAreas,
  shut = nothingShut,
  accessEditor,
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
  /** The lecture theatres' flat floor, their steps, or those with the seats. */
  theatre: Theatre
  doors: DoorDisplay
  vestibuleMode: VestibuleMode
  indoorPaths?: IndoorPaths
  /** The walking paths outside, which can also be picked while they show. */
  outdoorPaths: boolean
  planner?: Planner
  /** Drawn in place of the planner's own paths while they are edited. */
  pathEditor?: ReactNode
  /** A map of the campus plan being edited, in place of the campus and its floors. */
  planEditor?: ReactNode
  /** While the paths are edited: a floor on show under them, or the campus after one. */
  pathView?: 'floor' | 'outdoors'
  /** What the campus editor's Layers menu and lists ask of the map. */
  editorView?: EditorMapView
  /** The campus of another year, from the outside. */
  past?: { read: HistoryRead; year: number; onYear: (year: number) => void; onClose: () => void }
  trip?: ShownTrip
  stats?: ShownStats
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
  /** `also` and `label` are for an office whose rooms are one place. */
  chosen?: { storey: Storey; id: string; name: string; at: XY; also?: readonly string[]; label?: string }
  /** What some rooms are called in place of their own labels. */
  named?: ReadonlyMap<string, RoomLabel>
  /** Colours for some rooms, in place of what the rooms are for. */
  tint?: RoomTint
  /** What those colours mean. */
  tintKey?: readonly IndoorLegendEntry[]
  /** A few words beside a building's number, for a view of the whole campus. */
  buildingNotes?: ReadonlyMap<string, string>
  marks?: readonly CampusMark[]
  /** The one being looked at outdoors, by its id. */
  chosenMark?: string
  /** A mark outdoors was tapped. Those on a floor come with `onHit`. */
  onMark: (mark: CampusMark) => void
  /** The places are being edited: taps on the map choose, add and move them. */
  placeEditor?: { onChoose: () => void }
  /** Every mark, for the signs, flagpoles, hydrants and help phones that the model builds. Most of them have no symbol on the map. */
  signs?: readonly CampusMark[]
  /** The fences that stand at the time of the trip, or now. */
  fences?: readonly FencedArea[]
  /** What is blocked off at the time of the trip, or now. */
  areas?: readonly ClosedArea[]
  /** The doors that are shut then, and the lifts and stairs out of service. */
  shut?: readonly ShutPlace[]
  accessEditor?: AccessOnMap
  onSeen: (seen: Seen) => void
  onHit: (hit: FloorHit) => void
  onEnter: (id: string) => void
  onLocate: () => void
}) {
  const [saved, setSaved] = useState(initialDraft)
  const [ownBase, setBase] = useState<ImageryBasemap>('map')
  // An aerial photo has the campus of today.
  const base = past ? 'map' : (editorView?.base ?? ownBase)
  const then = useMemo(() => past && campusThen(past.read.history, past.year, past.read.notStanding(past.year)), [past])
  const lot = allMarks?.find(({ id, kind }) => id === chosenMark && kind === 'parking-lot')
  const marks = useMemo(() => (then ? allMarks?.filter(({ id }) => then.marks.has(id)) : allMarks), [allMarks, then])
  const [seen, setSeen] = useState<{ near: boolean; inside: boolean; venue: Venue }>({
    near: false,
    inside: false,
    venue: 'main',
  })
  const [covered, setCovered] = useState<DisplayStorey>()
  const [opened, setOpened] = useState(false)
  const [framed, setFramed] = useState(false)
  const [flight] = useState(() => campusFlight())
  const [tapped, setTapped] = useState<string>()
  const tappedArea = areas.find((a) => a.id === tapped)
  const tappedShut = accessEditor ? undefined : shut.find((place) => place.id === tapped)
  const tapShut = accessEditor?.onTap ?? setTapped
  const [refit, setRefit] = useState<{ from: Aim; aim: Aim }>()
  const floors = useRef<FloorPicker>(null)
  const [standing] = useState(standingPieces)
  const whole = useRef<WholeBuildings>({})
  const keepWhole = useCallback((buildings: WholeBuildings) => {
    whole.current = { ...whole.current, ...buildings }
  }, [])
  // A visitor's are left out until they are asked for. The editor has its own switches, in its Layers menu.
  const ownShown = {
    signs: useAtomValue(signsShownAtom),
    fences: useAtomValue(fencesShownAtom),
    trees: useAtomValue(treesShownAtom),
  }
  const { signs: signsShown, fences: fencesShown, trees: treesShown } = editorView ?? ownShown
  // A visitor's choice. The editors always show what there is to edit.
  const ownOff = useAtomValue(labelsOffAtom)
  const labelsOff = editorView ? noLabels : ownOff
  const ranksOff = useMemo(() => ranksWithout(labelsOff), [labelsOff])
  const early = !!past && past.year < STANDING_SINCE
  const look = useAtomValue(buildingLookAtom)
  const things = useMemo(
    () => [
      // These always show, from the year that the lights beside them do.
      ...markThings(past ? marksOfYear(signs, past.year, past.read) : signs, look),
      ...sceneryThings(look, past?.year),
      ...(signsShown && !early ? signs.filter(stands).map(signThing) : []),
      ...(fencesShown && !early ? fences.map(fenceThing) : []),
    ],
    [signs, fences, signsShown, fencesShown, early, past, look],
  )
  const treeList = useTrees(treesShown && !early)
  const trees = useMemo(() => treeList?.map((tree) => treeThing(tree, look)), [treeList, look])
  const bumps = useMemo(() => signs.filter(isBump), [signs])
  // An aerial photo shows its own curbs and speed bumps.
  const curbsAt = useMemo(() => {
    if (base !== 'map') return undefined
    return (at: XY) => !past || past.read.groundSince(at) <= past.year
  }, [base, past])
  const project = saved.draft?.project ?? original
  const fit = useMemo(() => fitCampus(project), [project])
  const overview = trip?.overview
  const campus = !planner && !overview && !review && !planEditor
  const [fitSlot, setFitSlot] = useState<HTMLElement | null>(null)
  const deckFit = campus && !outline ? fit : undefined
  const data = useMemo(
    () => createTrailData(network, planner?.slopes?.steepest, deckFit),
    [network, planner?.slopes, deckFit],
  )
  const editingPaths = !!pathEditor
  // The buildings hide the edited lines under the raised decks, so the model draws those there.
  const editedDeck = useSameDeck(
    useMemo(() => (editingPaths ? deckWalk(network, fit) : undefined), [editingPaths, network, fit]),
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
  // Over terrain the map keeps its picture of the ground once a source has nothing there any more, so a door that
  // was taken out stayed in view until the map moved. A new layer draws the ground again.
  const doorwaysDrawn = useMemo(() => (editingPaths ? JSON.stringify(doorways) : undefined), [editingPaths, doorways])
  const sportFocus = aim.at === 'sport'
  // Fitting the campus again from the map's own button holds until the page asks for something else.
  const looking = refit?.from === aim ? refit.aim : aim
  const agora = looking.at === 'agora' && campus && !trip
  const shell = looking.at === 'outside' && campus && !trip
  const leave = activeStep === undefined ? undefined : trip?.floors.steps[activeStep]
  const arrival = leave?.arrival
  const step = arrival && storeys[venueOf(arrival.storey)] === arrival.storey ? arrival : leave
  // A trip that stays indoors is drawn on its floors however far out the map has to go to show it.
  // So are rooms coloured by distance, which are read as a whole floor.
  // The editor's buildings stay whole until a floor is asked for.
  const opens = editorView ? editorView.floors || !!trip : !planner
  const bare = !!editorView && !editorView.buildings
  const inside =
    opens &&
    !review &&
    !planEditor &&
    !sportFocus &&
    !agora &&
    !shell &&
    !outline &&
    !past &&
    (seen.inside || (!!trip && !overview) || !!step || !!stats?.tint)
  const plan = usePlanDrawing(inside && !editorView ? storeys.main : undefined)
  const floor1Open = inside && !planEditor && (storeys.main === '1' || storeys.main === 'B')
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
    if (!modeled && !bare) return data.working
    // With the buildings off nothing holds the raised strips up, so the ground has those lines too.
    const hidden = new globalThis.Map<string, unknown>(bare ? undefined : data.upperWalk?.segments)
    for (const walk of modeled ?? []) for (const id of walk.edges ?? []) hidden.set(id, true)
    return groundTraces(network, data.levels, hidden)
  }, [data, network, modeled, bare])
  const filter = useMemo(
    () => (inside && covered ? ['<=', ['get', 'level'], pathsShown(covered)] : undefined),
    [inside, covered],
  )
  const traces = { ...data, working, filter }
  // The numbers stay until the floor under them is drawn, and wait for the campus to be framed.
  const numbered = framed && campus && !trip && !chosen && !(inside && opened) && !sportFocus && !outline
  const numbers = useMemo<BuildingNumber[]>(() => {
    const all = [
      ...drawing.labels.map(([id, x, , z]) => ({
        id,
        // The original 07 point sits on the outside steps. Label the Agora
        // roof beside them, keeping the visitor's indoor camera target.
        at: fit.forward(id === '07' ? pixel(-8, 71) : pixel(x / 1000, z / 1000)),
        label: 'Enter building ' + id,
      })),
      ...others,
    ]
    return then ? all.filter(({ id }) => !then.buildings.has(id)) : all
  }, [drawing, fit, then])
  const [room] = useState(labelRoom)
  const shelterAt = useMemo(() => [data.shelter.coordinate], [data.shelter])
  const numbersAt = useMemo(() => numbers.map((n) => n.at), [numbers])
  const venue = step ? venueOf(step.storey) : seen.venue
  useEffect(() => {
    onSeen({ inside, venue, agora, outside: shell, close: seen.inside })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page's setter; only what is seen matters
  }, [inside, venue, agora, shell, seen.inside])
  const dark = useDark()
  const palette = campusPalette(dark)
  const drawn = new Set<string>()
  // In real materials the buildings have no one colour.
  if (campus && !outline && look !== 'real') drawn.add('building')
  if (campus && !outline && outdoorPaths) drawn.add('path')
  const showDoorways =
    doorways && ((campus && outdoorPaths && !inside && !outline && !trip && !sportFocus) || planner?.mode === 'walk')
  if (showDoorways) drawn.add('approach')
  const priority = pathEditor || !planner ? 'off' : planner.access.priority
  const sloped =
    !pathEditor && planner?.mode === 'walk' && planner.access.slope && !!planner.slopes && priority === 'off'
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
  const { materials } = useIndoorMaterials(inside && storeys.main !== '5')
  const campusLegend = [
    ...(sloped ? slopeLegend() : []),
    ...snowLegend(priority),
    ...indoorLegend('campus', { dark, route: true }).filter((entry) => drawn.has(entry.id)),
  ]
  const roomLegend = indoorLegend(flat ? 'plan' : '3d', {
    dark: dark && !materials,
    route: !!trip && !overview,
    facility: venue !== 'main',
    lockers: storeys[venue] === '1',
  }).filter((entry) => entry.id !== 'route-current' || activeStep !== undefined)
  if (venue !== 'main') roomLegend.splice(1, 0, ...facilityLegend(storeys[venue], dark && !materials))
  // The materials are found by the drawing's light colours.
  if (materials) for (const entry of roomLegend) entry.colour = materials.legendColour(entry.colour, dark)
  const markLegend = (id: MarkGroup) => ({
    id: 'marks-' + id,
    label: markGroups[id].label,
    colour: groupColour(id, dark),
    symbol: 'point' as const,
  })
  for (const id of groupIds)
    if (marks?.some((mark) => mark.floor === storeys[venue] && markKinds[mark.kind].group === id))
      roomLegend.push(markLegend(id))
  const floorSwatch: Record<string, string | undefined> = {
    ...liftBadge,
    route: route?.colour,
    'route-current': route?.current,
  }
  const { classes } = stats ?? {}
  const legend = classes
    ? [
        ...classes.legend,
        ...(stats?.missed
          ? [{ id: 'distance-none', label: 'No walk', colour: classes.missed, symbol: 'area' as const }]
          : []),
        ...roomLegend.filter((e) => e.id === 'route').map((e) => ({ ...e, label: 'Walk', colour: route!.colour })),
      ]
    : inside && tintKey
      ? [...tintKey]
      : inside
        ? [
            ...roomLegend.map((e) => (floorSwatch[e.id] ? { ...e, colour: floorSwatch[e.id]! } : e)),
            ...campusLegend.filter((e) => onFloors.includes(e.id)),
          ]
        : campusLegend
  if (campus && !trip)
    for (const id of groupIds)
      if (
        !legend.some((e) => e.id === 'marks-' + id) &&
        marks?.some((mark) => !onFloor(mark) && markKinds[mark.kind].group === id)
      )
        legend.push(markLegend(id))
  for (const mode of ['closed', 'avoid'] as const)
    if (areas.some((a) => a.mode === mode && (a.floor === 'outdoors' || (inside && a.floor === storeys[venue]))))
      legend.push({ id: 'area-' + mode, label: areaWords({ mode }), colour: areaColour({ mode }), symbol: 'area' })
  const shutHere = shut.filter((place) => (inside ? place.floor === storeys[venue] : place.kind === 'entrance'))
  if (shutHere.some(({ look }) => look === 'shut'))
    legend.push({ id: 'shut', label: 'Locked or closed now', colour: shutColour('shut'), symbol: 'line' })
  if (shutHere.some(({ look }) => look === 'fob' || look === 'emergency'))
    legend.push({ id: 'shut-some', label: 'Fob or emergency only', colour: shutColour('fob'), symbol: 'line' })
  if (past) {
    const { rising, planned } = historyColours(dark)
    const { opened } = past.read.history
    if (opened.some(({ building, from, year }) => building && from && from <= past.year && past.year < year))
      legend.push({ id: 'rising', label: 'Being built', colour: rising, symbol: 'line' })
    if (past.year === PLANNED) legend.push({ id: 'planned', label: 'Proposed', colour: planned, symbol: 'area' })
  }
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
    <FitSlot value={fitSlot}>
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
          minZoom={FARTHEST}
          maxZoom={21}
          controls={
            <MapControls
              position="bottom-right"
              showCompass
              draggableCompass
              // On a phone a followed step's card stands here.
              className={cn('indoor-map-tools', activeStep !== undefined && 'max-sm:hidden')}
            >
              {/* The picker opens downwards. Keep its choices above the legend and phone sheet,
                  and over the fit button that comes after it. */}
              <div className="relative z-10 order-first">
                <MapBasemapControl choices={IMAGERY_BASEMAPS} value={base} onChange={editorView?.onBase ?? setBase}>
                  <BuildingLookChoice />
                  <TheatreChoice />
                  {inside && storeys.main && gatedFloors.has(storeys.main) && <GateOnMap />}
                  {!editorView && <StandingChoice />}
                  {!editorView && <PlanDrawingChoice floor={inside ? storeys.main : undefined} dark={dark} />}
                </MapBasemapControl>
              </div>
              <div ref={setFitSlot} className="contents" />
            </MapControls>
          }
          canvasContextAttributes={{ antialias: true }}
        >
          {/* Keep relief shading in Paths and slopes. Toggling it on indoor
            zooms also reloads elevation tiles at every floor transition. */}
          <CampusGround shaded={base === 'map' && !!planner} dark={dark} open={floor1Open} />
          <SatelliteImagery visible={base === 'satellite'} beforeId={dark ? undefined : LOWEST_ROAD} />
          {/* Before the views that frame a route, whose own camera move then has the last word. */}
          <CampusTilt flat={flat || outline || !!planEditor} flight={flight} />
          <InsideWatch aim={looking} onChange={setSeen} />
          <CampusCamera
            aim={looking}
            idle={(campus || !!pathView) && activeStep === undefined}
            flat={flat || outline}
            drawing={drawing}
            fit={fit}
            numbers={numbers}
            storeyInView={inside ? venue : undefined}
            flight={flight}
            onFramed={() => setFramed(true)}
          />
          {activeStep !== undefined && (
            <FollowCamera
              points={stepPoints ?? outside?.section}
              storey={step && storeys[venue]}
              flat={flat}
              flight={flight}
            />
          )}
          {((campus && !outline) || (planner && (!flat || !!pathEditor))) && (
            <CampusModel
              fit={fit}
              floors={floors}
              onStanding={standing.keep}
              open={floor1Open}
              onWhole={keepWhole}
              dark={dark && base === 'map'}
              upperWalk={data.upperWalk ?? editedDeck}
              outdoorPaths={(outdoorPaths || !!planner) && !bare}
              walks={outdoorPaths ? walks : undefined}
              entrances={network}
              strength={bare ? 0 : editorView?.outside}
              then={then}
              site={past?.read.site}
              areas={past?.read.history.areas}
              things={things}
              curbsAt={curbsAt}
              curbGround={!past}
              bumps={bumps}
              trees={trees}
            />
          )}
          {/* Without the buildings, a floor that waits would leave its own walls standing. */}
          {((seen.near && !bare) || inside) && !planEditor && (
            <FloorLayers
              ref={floors}
              standing={standing}
              whole={bare ? noneWhole : whole}
              campus={visitor}
              fit={fit}
              dark={dark}
              storeys={storeys}
              compareFourth={compareFourth}
              shown={inside}
              theatre={theatre}
              doors={doors}
              vestibuleMode={vestibuleMode}
              indoorPaths={indoorPaths}
              route={route}
              selected={
                chosen && {
                  storey: chosen.storey,
                  id: chosen.id,
                  x: chosen.at[0],
                  z: chosen.at[1],
                  also: chosen.also,
                  name: chosen.label,
                }
              }
              tint={tint}
              named={named}
              marks={marks}
              room={room}
              areas={areas}
              shut={shut}
              still={!!accessEditor}
              onArea={setTapped}
              onPoint={stats?.onPoint}
              onHit={onHit}
              onCover={setCovered}
              venue={venue}
              onOpen={setOpened}
              labels={editorView?.labels}
              without={ranksOff}
              plan={plan}
              strength={plan?.pale ? PALE_FLOOR : editorView?.floor}
              onSeveral={editorView && ((taps, at) => editorView.onSeveral(taps, at, setTapped))}
            />
          )}
          {review ? (
            <EntranceLayers pitch={flat ? 0 : TILT} trails={data} entrance={review} open={onLocate} />
          ) : planEditor ? (
            planEditor
          ) : pathEditor ? (
            pathEditor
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
              flight={flight}
              onStep={onStep}
            />
          ) : null}
          {(!campus || bare) && !planEditor && (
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
              key={doorwaysDrawn}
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
          {!outline && base === 'map' && !past && <CampusRoads dark={dark} real={look === 'real'} />}
          {!outline && base === 'map' && <CampusBuildings dark={dark} without={then?.buildings} />}
          {past && (
            <Suspense fallback={null}>
              <HistoryLayers read={past.read} year={past.year} dark={dark} />
            </Suspense>
          )}
          {!outline && (
            <ParkingStalls
              colour={base === 'satellite' ? '#ffffff' : stallColours[dark ? 'dark' : 'light']}
              without={then?.lots}
            />
          )}
          {lot && !past && <StallNumbers key={lot.id} at={lot.at} />}
          <OutdoorAreas areas={areas} onArea={setTapped} />
          {placeEditor ? (
            <Suspense fallback={null}>
              <PlaceEditLayers floors={floors} onChoose={placeEditor.onChoose} />
            </Suspense>
          ) : (
            (campus || pathEditor) &&
            !trip &&
            marks && (
              <OutdoorMarks
                marks={marks}
                chosen={chosenMark}
                avoid={shelterAt}
                room={room}
                onMark={onMark}
                passive={editorView?.quietMarks}
              />
            )
          )}
          {numbered && !labelsOff.has('buildings') && (
            <BuildingNumbers numbers={numbers} notes={buildingNotes} stops={shelterAt} room={room} onEnter={onEnter} />
          )}
          {!inside && !planner && !planEditor && (
            <ShutEntrances shut={shut} fit={fit} near={seen.near} onOpen={tapShut} />
          )}
          {campus && accessEditor?.layers({ fit, floors, inside, storey: storeys[venue] })}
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
              {outdoorPaths && <TraceLines data={traces} faint />}
              {outdoorPaths && !stats && !editorView?.quietPaths && (
                <PathPicker data={traces} pick={onOutdoor} covered={(at) => !!floors.current?.covers(at)} />
              )}
              {!stats &&
                !accessEditor &&
                !past &&
                !labelsOff.has('parking') &&
                outdoorFrom?.id !== 'P01' &&
                outdoorTo?.id !== 'P01' && (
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
          {editorView && (
            <Suspense fallback={null}>
              <EditorMapTools floors={floors} fit={fit} storey={inside ? storeys[venue] : undefined} />
            </Suspense>
          )}
          {/* A followed step's cards take its place. */}
          {activeStep === undefined && !planEditor && (
            <IndoorLegend entries={legend} title={classes && stats?.title} steady />
          )}
        </Map>
        {past && (
          <Suspense fallback={null}>
            <HistoryTimeline history={past.read.history} year={past.year} onYear={past.onYear} onClose={past.onClose} />
          </Suspense>
        )}
        {tappedArea && <AreaCard area={tappedArea} onClose={() => setTapped(undefined)} />}
        {tappedShut && <PlaceCard {...tappedShut} onClose={() => setTapped(undefined)} />}
        {campus && !trip && (
          <>
            <FitButton label={sportFocus ? 'Fit Sport Centre' : 'Fit campus'} onClick={fitCampusAgain} />
            {saved.warning && (
              <div style={belowToolbar} className="absolute left-3 top-16" data-map-chrome>
                <InlineAlert tone="warning" title={saved.warning} />
              </div>
            )}
          </>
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
    </FitSlot>
  )
}
