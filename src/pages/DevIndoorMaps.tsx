import { INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH } from './dev-indoor-maps/path'
import { ClassroomLink } from './dev-indoor-maps/classes/ClassroomLink'
import { lowerHall } from './dev-indoor-maps/lowerFloors'
import {
  pathOptions,
  pathsByType,
  visiblePaths,
  type IndoorPaths,
  type PathFilter,
} from './dev-indoor-maps/indoorPaths'
import {
  destinations,
  facilityName as buildingName,
  facilityPlace,
  isFacility,
  levels,
} from './dev-indoor-maps/facilityRoutes'
import { useDark } from './dev-indoor-maps/useDark'
import { belowToolbar, mapControl, mapOptions } from './dev-indoor-maps/mobileToolbar'
import { readPlace, readRoute, routeParams } from './dev-indoor-maps/routeLink'
import { LeavingField, TripNotices } from './dev-indoor-maps/LeavingField'
import { readCampusTime } from './dev-indoor-maps/openHours'
import { useFollowing } from './dev-indoor-maps/useFollowing'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useStudyPanel } from './dev-indoor-maps/useLibrary'
import { TripReasons } from './dev-indoor-maps/TripReasons'
import { useTapAccess } from './dev-indoor-maps/useTapAccess'
import { useCampusRules } from './dev-indoor-maps/useCampusRules'
import { SportPlans, SportPanel } from './dev-indoor-maps/SportReview'
import { sportRoom, sportStop } from './dev-indoor-maps/sportCentre'
import { readStudyLink, studyParams, studyRooms } from './dev-indoor-maps/studyRooms'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { layerShown, marksPassive, marksShown, switchLayer, type EditorLayer } from './dev-indoor-maps/editor/layers'
import type { Tap } from './dev-indoor-maps/editorMapView'
import { editorLayersAtom, pickListAtom, type PickItem } from './dev-indoor-maps/state/editorView'
import { MarkPicture } from './dev-indoor-maps/MarkPicture'
import { StallCount } from './dev-indoor-maps/StallNumbers'
import {
  isMark,
  markKinds,
  noDirections,
  onFloor,
  plainMarks,
  searchMarks,
  type CampusMark,
} from './dev-indoor-maps/campusMarks'
import { endText, listedPlace } from './dev-indoor-maps/markEnds'
import { withoutOver } from './dev-indoor-maps/marksOverFloor'
import { useMarkEnds } from './dev-indoor-maps/useMarkEnds'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Building2,
  Bike,
  Bus,
  CalendarCheck,
  CalendarDays,
  Camera,
  Car,
  ChartColumn,
  ChevronDown,
  Coffee,
  Construction,
  DoorClosed,
  DoorOpen,
  Footprints,
  Images,
  PersonStanding,
  Signpost,
  Library,
  Link2,
  LockKeyhole,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pencil,
  Spline,
  Presentation,
  Route,
  ScanLine,
  ShoppingBag,
  Toilet,
  Trees,
  Users,
  Utensils,
  type LucideIcon,
} from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { cn } from '@/lib/utils'
import { failureText, settledSuccess } from '@/lib/state/results'
import { BuildingLookChoice } from './dev-indoor-maps/BuildingLookChoice'
import { GuideDrawing, GuidePanel, useGuide } from './dev-indoor-maps/CampusGuide'
import { entryName } from './dev-indoor-maps/guide'
import {
  campusAtom,
  editedNetworkAtom,
  editedNetworkIdle,
  editedOfficesAtom,
  groundAtom,
  groundIdle,
  indoorPathsAtom,
  indoorPathsIdle,
  editedMarksAtom,
  marksAtom,
  officesAtom,
  routeAtom,
  type RouteAsk,
} from './dev-indoor-maps/state/web'
import { campusHistoryAtom, campusHistoryIdle } from './dev-indoor-maps/state/history'
import { FIRST_YEAR } from './dev-indoor-maps/campusHistory'
import { useAtomValue } from '@effect/atom-react'
import { placeToolAtom } from './dev-indoor-maps/state/placeTool'
import { theatreAtom } from './dev-indoor-maps/state/theatre'
import { labelsOffAtom } from './dev-indoor-maps/state/mapLabels'
import { LabelChoice } from './dev-indoor-maps/LabelChoice'
import { SharePlace } from './dev-indoor-maps/SharePlace'
import { RoomExtras, StudyRoomsPanel } from './dev-indoor-maps/StudyRooms.tsx'
import { OfficeDirectory, OfficeRow, OfficesHere, PlaceCard } from './dev-indoor-maps/OfficeDirectory'
import {
  officeKey,
  officeName,
  officeRef,
  placeKey,
  placeNumber,
  type OfficeEntry,
  type OfficePlace,
  type OfficeRef,
  type Offices,
} from './dev-indoor-maps/offices'
import { EntrancePanel } from './dev-indoor-maps/EntrancePanel'
import { standaloneSite } from '@/lib/standalone'
import { editorSteps, type EditorStep } from './dev-indoor-maps/editor/steps'
import { reviewEntrances, type Entrance } from './dev-indoor-maps/entrances'
import { CITY_URL, fitCampus, original } from './dev-indoor-maps/alignment'
import {
  forestryNode,
  usesOutdoorPaths,
  forestryStop,
  initialDraft,
  indoors,
  type CampusMapData,
  type Destination,
} from './dev-indoor-maps/campusJourney'
import { distanceText, type XY } from './dev-indoor-maps/walking'
import { joinProfiles, walkProfile } from './dev-indoor-maps/campusGround'
import { WalkSlope } from './dev-indoor-maps/WalkSlope'
import { TrailPanel, useTrailPlanner } from './dev-indoor-maps/TrailPlanner'
import {
  indoorMap,
  indoorViews,
  pathDetail,
  pathTypes,
  quickSearches,
  type QuickSearch,
} from './dev-indoor-maps/presentation'
import { TheatreChoice } from './dev-indoor-maps/TheatreSeats'
import type { Aim, Seen } from './dev-indoor-maps/CityMap'
import { fifthBuilding, fifthCentres, type FifthBuilding } from './dev-indoor-maps/fifthFloor'
import type { Storeys } from './dev-indoor-maps/FloorLayers'
import { routeEndpoint, visitorSearch } from './dev-indoor-maps/visitorSearch'
import { placeDescription, type ModelRoom } from './dev-indoor-maps/modelNumbers'
import type { FloorHit } from './dev-indoor-maps/floorOverlay'
import {
  storeyBadge,
  storeyName,
  storeysOf,
  venueNames,
  venueOf,
  type Storey,
  type DisplayStorey,
  type DoorDisplay,
  type VestibuleMode,
} from './dev-indoor-maps/mapFloors'
import { useLanding } from './dev-indoor-maps/useLanding'
import { TripCards } from './dev-indoor-maps/TripCards'
import { readStatsLink, statsParams } from './dev-indoor-maps/campusStatsLink'
import { aTarget, placeName } from './dev-indoor-maps/campusStatsView'
import { useCampusStats, type ShownWalk } from './dev-indoor-maps/useCampusStats'
import { instructionRef, resumeInstruction, routeChanged } from './dev-indoor-maps/instructionLink'
import { choiceAtPace, estimateWalk, guideAtPace, timeBreakdown } from '@/lib/routeTools/indoorTiming'
import { serviceAdvice } from './dev-indoor-maps/serviceAdvice'
import { comparisonRow } from './dev-indoor-maps/visitorTrip'
import { tripRestrictions } from './dev-indoor-maps/closureLink'
import { remainingStop, returnWalk, offerStop } from './dev-indoor-maps/routeHelp'
import { TripHelp, type HelpMode } from './dev-indoor-maps/TripHelp'
import { instructionRow, isLanding } from './dev-indoor-maps/guideStep'
import { tripGuide } from './dev-indoor-maps/tripGuide'
import { visited } from './dev-indoor-maps/tripShape'
import { MapOverlayRoot } from '@/components/ui/map-overlays'
import {
  floorName,
  PUBLIC_MAP,
  visitorLink,
  type Floor,
  type Outline,
  type Profile,
  type Status,
  type Visitor,
} from './dev-indoor-maps/campus'

const InteriorExplorer = lazy(() => import('./dev-indoor-maps/InteriorExplorer'))
const SignsPage = lazy(() => import('./dev-indoor-maps/SignsPage'))
const BuildingPlans = lazy(() => import('./dev-indoor-maps/BuildingPlans'))
const FloorReviewMap = lazy(() => import('./dev-indoor-maps/FloorReviewMap'))
const loadCityMap = () => import('./dev-indoor-maps/CityMap')
const CityMap = lazy(loadCityMap)
const CampusStatsPanel = lazy(() => import('./dev-indoor-maps/CampusStatsPanel'))
const EditorLayersMenu = lazy(() => import('./dev-indoor-maps/editor/EditorLayersMenu'))
const CampusEditor = lazy(() => import('./dev-indoor-maps/editor/CampusEditor'))
const HistoryPanel = lazy(() =>
  import('./dev-indoor-maps/CampusHistory.tsx').then((m) => ({ default: m.HistoryPanel })),
)
const AccessEditLayers = lazy(() => import('./dev-indoor-maps/AccessEditLayers'))
const PlanEditLayers = lazy(() => import('./dev-indoor-maps/PlanEditLayers'))
const PathEditLayers = lazy(() => import('./dev-indoor-maps/PathEditLayers'))
const WalkView = lazy(() => import('./dev-indoor-maps/walk/WalkView'))
const CampusPhoto = lazy(() => import('./dev-indoor-maps/CampusPhotoWorkspace'))
const PhotoPages = lazy(() => import('./dev-indoor-maps/photos/PhotoPages'))

export default function DevIndoorMaps() {
  return (
    <ToolState>
      <IndoorMaps />
    </ToolState>
  )
}

function IndoorMaps() {
  const [params] = useSearchParams()
  if (import.meta.env.DEV && params.get('view') === 'review')
    return (
      <Suspense fallback={<p role="status">Opening review map…</p>}>
        <FloorReviewMap />
      </Suspense>
    )
  if (params.get('view') === 'buildings')
    return (
      <Suspense fallback={<p role="status">Opening building plans…</p>}>
        <BuildingPlans />
      </Suspense>
    )
  if (params.get('view') === 'walk')
    return (
      <Suspense fallback={<p role="status">Opening the campus walk…</p>}>
        <WalkView />
      </Suspense>
    )
  if (params.get('view') === 'signs')
    return (
      <Suspense fallback={<p role="status">Opening the signs…</p>}>
        <SignsPage />
      </Suspense>
    )
  if (params.get('view') === 'photo')
    return (
      <Suspense fallback={<p role="status">Opening photo tools…</p>}>
        <CampusPhoto />
      </Suspense>
    )
  if (params.get('view') === 'photos')
    return (
      <Suspense fallback={<p role="status">Opening the photo map…</p>}>
        <PhotoPages />
      </Suspense>
    )
  return <VisitorMap />
}

function VisitorMap() {
  // The map's code is as large as the campus data. Fetch the two together, not one after the other.
  useEffect(() => {
    // `CityMap` reports a failure when it is drawn.
    loadCityMap().catch(() => undefined)
  }, [])
  const { data, error, retry } = useRead(campusAtom)
  if (data) return <CampusMap campus={data} />
  return (
    <div className="grid h-full place-content-center p-6">
      {error ? (
        <InlineAlert tone="error" title="The UNBC campus map is unavailable">
          {import.meta.env.DEV ? (
            <p>
              Run <code>npm run build:campus</code> in the OpenIndoorMaps checkout beside PGMaps.
            </p>
          ) : (
            <p>Check your connection and retry, or open the map in OpenIndoorMaps.</p>
          )}
          <div className="mt-3 flex gap-4">
            <TextButton onClick={retry}>Retry</TextButton>
            <ExternalLink href={PUBLIC_MAP}>Open public 3D map</ExternalLink>
          </div>
        </InlineAlert>
      ) : (
        <p role="status">Opening UNBC…</p>
      )}
    </div>
  )
}

const quickIcons: Record<QuickSearch, LucideIcon> = {
  Library,
  Food: Utensils,
  Coffee,
  Bookstore: ShoppingBag,
  'Lecture halls': Presentation,
  Washrooms: Toilet,
  Lockers: LockKeyhole,
  Parking: Car,
  Bus,
  Bikes: Bike,
}

type WebCampus = CampusMapData & { modelRooms: ModelRoom[] }

function PlaceInput({
  campus,
  label,
  placeholder,
  place,
  onLocate,
  marks = [],
  onMark,
  offices,
  onOffice,
  quick = false,
  indoorsOnly = false,
  onChange,
}: {
  campus: WebCampus
  label: string
  placeholder?: string
  place?: Destination | ModelRoom | CampusMark
  onLocate?: (item: ModelRoom) => void
  /** Also finds exits, pay stations and the like. */
  marks?: readonly CampusMark[]
  onMark?: (mark: CampusMark) => void
  /** Also finds offices, services and people. */
  offices?: Offices
  onOffice?: (entry: OfficeEntry) => void
  /** Offer the common searches while nothing is typed. */
  quick?: boolean
  /** Leaves out stops on the outdoor paths. */
  indoorsOnly?: boolean
  /** `inside` is the room that was asked for, when directions can only lead to the one it is entered through. */
  onChange: (place?: Destination, inside?: ModelRoom) => void
}) {
  const [query, setQuery] = useState('')
  const frontOf = (item: OfficePlace) => offices?.frontOf(item) ?? item
  const search = visitorSearch(campus, campus.modelRooms, place ? '' : query, offices)
  const { locations: drawn, places: listed, exact, term, code, mapOnly } = search
  const wayIn = (item: OfficePlace) => offices?.wayIn(item)
  // A typed number always selects that room. An office's main desk could be in another building.
  const known = onOffice
    ? search.rows
    : offices && !code && !mapOnly
      ? search.rows.filter((entry) => routeEndpoint(offices.mainOf(entry), offices))
      : []
  function openEntry(entry: OfficeEntry) {
    if (onOffice) return onOffice(entry)
    if (!offices) return
    const main = offices.mainOf(entry)
    const end = routeEndpoint(main, offices)
    if (end) choose(end, main && 'number' in main ? main : undefined)
  }
  // An office with a front room is found once, whether by its name or by any of its rooms.
  const fronts = known.flatMap((entry) => {
    const main = entry.group?.front ? offices?.mainOf(entry) : undefined
    return main && offices?.combined(main)?.group === entry.group ? [{ entry, main }] : []
  })
  const people = known.filter((entry) => !fronts.some((front) => front.entry === entry))
  const found = [
    ...new Map(
      [...fronts.map(({ main }) => main), ...drawn, ...listed].map((item) => {
        const front = frontOf(item)
        const shown = !onLocate && 'number' in front ? item : front
        return [placeKey(shown), shown]
      }),
    ).values(),
  ]
  const locations = onLocate ? found.filter((item): item is ModelRoom => 'number' in item) : []
  const results = found
    .filter((item): item is Destination => !('number' in item))
    .filter((item) => !indoorsOnly || !!spotOf(item))
  const inner = onLocate ? [] : found.filter((item): item is ModelRoom => 'number' in item && !!wayIn(item))
  /** The office whose rooms this front room stands for. */
  function standsFor(item: OfficePlace) {
    const one = offices?.combined(item)
    return one?.group.front && frontOf(item) === item ? one : undefined
  }
  function describe(item: OfficePlace) {
    if (!('number' in item) && !indoors(item)) return ''
    const way = wayIn(item)
    // The hallway in front of a place has its name.
    return way && placeNumber(way) !== placeNumber(item)
      ? 'Entered through ' + placeNumber(way)
      : placeDescription(item, !!way)
  }
  const fronted = results.flatMap((item) => {
    const one = standsFor(item)
    return one ? [{ item, group: one.group }] : []
  })
  const plain = results.filter((item) => !standsFor(item))
  const { roomFirst, namedRoom } = search
  const peopleRows = people.map((entry) => <OfficeRow key={officeKey(entry)} entry={entry} onOpen={openEntry} />)
  const small = onMark && !place && !code ? searchMarks(marks, term) : []
  function locate(item: ModelRoom) {
    setQuery('')
    onLocate?.(item)
  }
  function show(mark: CampusMark) {
    setQuery('')
    onMark?.(mark)
  }
  function choose(item?: Destination, inside?: ModelRoom) {
    setQuery('')
    onChange(item, inside)
  }
  if (place && isMark(place)) {
    const { label: kind } = markKinds[place.kind]
    return (
      <PlaceCard
        room={place.name}
        floor={markFloor(place)}
        icon={
          <span className="shrink-0 text-primary">
            <MarkPicture mark={place} className="size-12 rounded border p-0.5" />
          </span>
        }
        detail={
          place.kind === 'parking-lot' ? (
            <StallCount mark={place} otherwise={kind} />
          ) : (
            [place.name !== kind && kind, place.building && 'Building ' + place.building, place.note]
              .filter(Boolean)
              .join(' · ')
          )
        }
        entries={[]}
        clearLabel={'Clear ' + label}
        onClear={() => choose()}
      />
    )
  }
  if (place) {
    const location = 'number' in place
    const floor =
      location || indoors(place) ? floorName(place.floor) : isFacility(place) ? levels[place.level] : 'Outdoors'
    return (
      <PlaceCard
        room={location ? place.number : place.name}
        floor={floor}
        combined={offices?.combined(place)}
        detail={
          location || indoors(place)
            ? describe(place)
            : isFacility(place)
              ? buildingName(place.facility)
              : pathDetail(place.id)
        }
        entries={offices?.here(place) ?? []}
        clearLabel={'Clear ' + label}
        onOpen={onOffice}
        // While a route is chosen its own address is the one to share.
        share={
          <>
            {(location || indoors(place)) && <RoomExtras number={location ? place.number : place.name} />}
            {onLocate && (location || indoors(place)) && (
              <ClassroomLink number={location ? place.number : place.name} />
            )}
            {onLocate && <SharePlace place={place} start={location ? wayIn(place) : place} />}
          </>
        }
        onClear={() => choose()}
      />
    )
  }
  return (
    <div data-testid="indoor-place-input">
      <SearchInput
        aria-label={label}
        icon
        placeholder={placeholder ?? label}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const others = people.length + found.length
            if (mapOnly && !onLocate) return
            if (namedRoom && results.includes(namedRoom)) return choose(namedRoom)
            if (small.length === 1 && !others) return show(small[0])
            if (people.length === 1 && !found.length && !small.length) return openEntry(people[0])
            const front = exact.length === 1 && frontOf(exact[0])
            if (front && 'number' in front) {
              if (onLocate) locate(front)
              else if (wayIn(front)) choose(wayIn(front), front)
            } else if (front) choose(front)
            else if (locations.length === 1 && !results.length) locate(locations[0])
            else if (inner.length === 1 && !results.length) choose(wayIn(inner[0]), inner[0])
            else if (
              !locations.length &&
              !inner.length &&
              results.length === 1 &&
              (code || (!people.length && !small.length))
            )
              choose(results[0])
          }
          if (e.key === 'Escape') setQuery('')
        }}
      />
      {quick && !query && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common searches">
          {quickSearches.map(({ label, query }) => {
            const Icon = quickIcons[label]
            return (
              <Button key={label} size="xs" variant="outline" onClick={() => setQuery(query)}>
                <Icon /> {label}
              </Button>
            )
          })}
        </div>
      )}
      {!roomFirst && peopleRows}
      {small.map((mark) => (
        <ResultRow
          key={mark.id}
          leading={<MarkPicture mark={mark} />}
          title={mark.name}
          subtitle={
            mark.kind === 'parking-lot' ? (
              <StallCount mark={mark} otherwise={markKinds[mark.kind].label} />
            ) : (
              [mark.building && 'Building ' + mark.building, mark.note ?? markKinds[mark.kind].label]
                .filter(Boolean)
                .join(' · ')
            )
          }
          trailing={markFloor(mark)}
          onClick={() => show(mark)}
        />
      ))}
      {[...locations, ...inner].map((item) => {
        const go = () => (onLocate ? locate(item) : choose(wayIn(item), item))
        const one = standsFor(item)
        const key = placeKey(item)
        return one ? (
          <OfficeRow key={key} entry={{ group: one.group }} onOpen={go} />
        ) : (
          <ResultRow
            key={key}
            title={item.alias ? item.number + ' · ' + item.alias : item.number}
            subtitle={describe(item)}
            trailing={floorName(item.floor)}
            onClick={go}
          />
        )
      })}
      {fronted.map(({ item, group }) => (
        <OfficeRow key={placeKey(item)} entry={{ group }} onOpen={() => choose(item)} />
      ))}
      {plain.map((item) => (
        <ResultRow
          key={indoors(item) ? item.key : item.id}
          title={item.name}
          subtitle={
            indoors(item) ? describe(item) : isFacility(item) ? buildingName(item.facility) : pathDetail(item.id)
          }
          trailing={indoors(item) ? floorName(item.floor) : isFacility(item) ? levels[item.level] : 'Outdoors'}
          onClick={() => choose(item)}
        />
      ))}
      {roomFirst && peopleRows}
      {search.suggestion && !small.length && (
        <ResultRow title={'Did you mean ' + search.suggestion + '?'} onClick={() => setQuery(search.suggestion!)} />
      )}
      {query.trim() &&
        !search.suggestion &&
        !people.length &&
        !locations.length &&
        !inner.length &&
        !results.length &&
        !small.length && (
          <p role="status" className="py-2 text-xs text-muted-foreground">
            {mapOnly ?? 'No matches. Try a room number, building, office or person.'}
          </p>
        )}
    </div>
  )
}

type Mode = 'map' | 'trails' | 'guide' | 'stats' | 'offices' | 'study'
/** Where a destination is on its floor, for those that are on one. */
function spotOf(place?: Destination): { storey: Storey; at: XY } | undefined {
  if (indoors(place)) return { storey: place.floor, at: place.local }
  const room = isFacility(place) ? destinations.find((d) => d.id === place.id) : undefined
  return room && { storey: room.level, at: room.at }
}
const roomOf = (place: Destination) => (indoors(place) ? place.name : place.id)
const keyOf = (place: Destination) => (indoors(place) ? place.key : place.id)

/** Both ends of a measured walk as directions know them. */
function walkEnds(campus: WebCampus, walk?: ShownWalk): [Destination, Destination] | undefined {
  const start = walk && ('key' in walk.from ? walk.from : (walk.from.room ?? walk.from.near))
  const a = start && listedPlace(campus, start)
  const b = walk && listedPlace(campus, walk.to)
  return a && b && keyOf(a) !== keyOf(b) ? [a, b] : undefined
}

/** How much of a phone's sheet shows a found route's length, its Start button and its ends. */
const FOUND = 348
// Seen at an angle or from straight above, outdoors and on every floor, under the names the phone uses.
const angles = indoorViews.filter((v) => v.value !== 'campus')
const comparisonFloors = [
  { value: '4', label: '4', title: 'Floor 4 only' },
  { value: 'both', label: 'Both', title: 'Floors 4 and 5' },
  { value: '5', label: '5', title: 'Floor 5 only' },
] as const

function pathStatus(
  paths: IndoorPaths | undefined,
  floor: DisplayStorey | undefined,
  filter: PathFilter,
  coloured: boolean,
) {
  if (!paths) return 'Loading indoor paths…'
  if (!floor) return 'Open a floor to see its paths.'
  const label = storeyName(floor) + ' · '
  if (floor === '5') return label + 'Drawing only. No indoor paths are mapped.'
  if (!paths.get(floor)?.length) return label + 'No paths of this type are mapped on this floor.'
  if (coloured) return label + 'Each line has the colour of its type. Circles mark floor changes. Access is unverified.'
  const description = {
    all: 'mapped paths. Circles mark floor changes.',
    main: 'main paths. Circles mark floor changes.',
    doors: 'doorways and room approaches.',
    entrances: 'connections to exterior doors.',
  }
  return label + 'Purple lines show ' + description[filter] + ' Access is unverified.'
}

function fifthAim(code: FifthBuilding) {
  return {
    at: 'inside' as const,
    storey: '5' as const,
    points: [fifthCentres[code]],
    zoom: code === '04' ? 19.4 : 18.8,
  }
}

/** The floors with the Doors layer off. */
const noDoors: DoorDisplay = { showRooms: false, framePassages: false }
const editorViews: Record<EditorStep, Mode> = {
  paths: 'trails',
  doors: 'trails',
  offices: 'offices',
  places: 'map',
  access: 'map',
  plan: 'map',
  logos: 'map',
  walk: 'map',
}
const markFloor = (mark: CampusMark) => (onFloor(mark) ? storeyName(mark.floor) : 'Outdoors')

/** Where the one map is on the page. */
function MapSlot({ stage }: { stage: HTMLElement }) {
  // Only when it moves: putting it back where it is would take the focus from whatever has it.
  const hold = useCallback(
    (node: HTMLDivElement | null) => {
      if (node && stage.parentElement !== node) node.appendChild(stage)
    },
    [stage],
  )
  return <div className="absolute inset-0" ref={hold} />
}

/** The Library's floor with most of its study rooms, close enough to read them. */
function studyAim({ directory }: WebCampus): Extract<Aim, { at: 'inside' }> {
  const points = studyRooms.flatMap(({ room }) => {
    const spot = spotOf(directory.pick(room, '2'))
    return spot ? [spot.at] : []
  })
  return { at: 'inside', storey: '2', points, zoom: 19.6 }
}

function CampusMap({ campus }: { campus: WebCampus }) {
  const view = useRef<Visitor | null>(null)
  const [seen, setSeen] = useState<Seen>({ inside: false, venue: 'main' })
  const location = useLocation()
  const [params, writeParams] = useSearchParams()
  const [saved] = useState(() => readRoute(campus, location.search))
  const awaitingViewer = useRef(!!saved)
  const restoreStep = useRef<number | undefined>(undefined)
  const linked = useRef(!!saved)
  const [arrival] = useState(() => (saved ? undefined : readPlace(campus, location.search)))
  const viewName = params.get('view')
  const requestedView = viewName === 'study' && !readStudyLink(params) ? null : viewName
  const startFifth = !saved && requestedView === 'developer' && params.get('floor') === '5'
  const [showFifth, setShowFifth] = useState(startFifth)
  const [compareFourth, setCompareFourth] = useState(true)
  const openStats = !saved && requestedView === 'stats'
  const [statsLink] = useState(() => (openStats ? readStatsLink(params) : undefined))
  const statsFloor = statsLink?.from?.storey ?? statsLink?.scope?.storey ?? '1'
  // Each building keeps its own floor: the Sport Centre's middle level is its entrance.
  const [storeys, setStoreys] = useState<Storeys>({
    main: startFifth ? '5' : '1',
    '14': '14-2',
    '11': '11-1',
    ...(openStats && { [venueOf(statsFloor)]: statsFloor }),
    ...(!saved && requestedView === 'study' && { main: '2' as const }),
  })
  const openDirections = !saved && requestedView === 'directions'
  // Editing opens its own workspace round the same map. Each step has the view it works in.
  const [editor, setEditor] = useState<EditorStep | undefined>(() => {
    const asked = params.get('edit')
    // `1` is how links named it before there were steps.
    if (asked === '1') return requestedView === 'trails' ? 'paths' : 'offices'
    return editorSteps.find((step) => step === asked)
  })
  const [chosenMode, setMode] = useState<Mode>(() => {
    const requested = saved ? null : requestedView
    if (import.meta.env.DEV && (requested === 'directory' || requested === 'site' || requested === 'guide'))
      return 'guide'
    if (requested === 'sport' || requested === 'nsc' || requested === 'efl') return 'map'
    return requested === 'trails' || requested === 'stats' || requested === 'offices' || requested === 'study'
      ? requested
      : 'map'
  })
  const mode = editor ? editorViews[editor] : chosenMode
  const [sport, setSport] = useState<false | 'exterior' | 'plans'>(() =>
    !saved && requestedView === 'sport' ? 'exterior' : false,
  )
  const [interior, setInterior] = useState<'14' | '11' | undefined>(() => {
    if (saved) return undefined
    const v = requestedView
    return v === 'nsc' ? '14' : v === 'efl' ? '11' : undefined
  })
  const [room, setRoom] = useState<string>()
  const [aim, setAim] = useState<Aim>(() => {
    if (saved) return { at: 'campus' }
    if (startFifth) {
      const code = params.get('building')
      return fifthAim(fifthBuilding(code) ? code : '04')
    }
    switch (requestedView) {
      case 'agora':
        return { at: 'agora' }
      case 'outside':
        return { at: 'outside', building: params.get('building') ?? undefined }
      case 'sport':
        return { at: 'sport' }
      case 'nsc':
        return { at: 'floor', storey: '14-2' }
      case 'efl':
        return { at: 'floor', storey: '11-1' }
      // Links from before the floors moved onto the map.
      case '3d':
      case 'plan':
        return { at: 'floor', storey: '1' }
      case 'stats':
        return { at: 'floor', storey: statsFloor }
      case 'study':
        return studyAim(campus)
      default:
        return { at: 'campus' }
    }
  })
  const [outlineFor, setOutlineFor] = useState<Aim>()
  const [editing, setEditing] = useState(false)
  const [showPaths, setShowPaths] = useState(false)
  const [pathFilter, setPathFilter] = useState<PathFilter>('all')
  const [alternatives, setAlternatives] = useState(false)
  const dark = useDark()
  const [colourPaths, setColourPaths] = useState(false)
  const [showOutdoor, setShowOutdoor] = useState(false)
  // The editor's Layers menu says what its map shows. A visitor's map does not ask it.
  const [layers, setLayers] = useAtom(editorLayersAtom)
  const inLayers = (layer: EditorLayer, step = editor) => !step || layerShown(layers, step, layer)
  const indoorShown = editor ? inLayers('indoor') : showPaths
  const indoor = useRead(indoorShown ? indoorPathsAtom : indoorPathsIdle)
  const displayedPaths = useMemo(
    () =>
      !indoorShown || !indoor.data
        ? undefined
        : colourPaths
          ? pathsByType(indoor.data)
          : visiblePaths(indoor.data, pathFilter, alternatives),
    [indoorShown, indoor.data, pathFilter, alternatives, colourPaths],
  )
  const [lift, setLift] = useState(saved?.lift ?? false)
  const [drawing, setDrawing] = useState<Outline>()
  const trails = mode === 'trails'
  const guiding = mode === 'guide'
  const measuring = mode === 'stats'
  const browsing = mode === 'offices'
  const studying = mode === 'study'
  const study = useStudyPanel(studying, dark, location.search)
  const studyMap = study.map
  // Changes to the offices and the paths show everywhere on the page while they are being edited.
  const offices = useRead(editor ? editedOfficesAtom : officesAtom)
  const officeLabels = useMemo(() => offices.data?.mapLabels(), [offices.data])
  const named = useMemo(
    () => (studyMap ? new Map([...(officeLabels ?? []), ...studyMap.named]) : officeLabels),
    [officeLabels, studyMap],
  )
  const editedNetwork = useRead(editor ? editedNetworkAtom : editedNetworkIdle).data
  const walkingCampus = useMemo(
    () => (editedNetwork ? { ...campus, network: editedNetwork } : campus),
    [campus, editedNetwork],
  )
  const pathEditor = editor === 'paths' || editor === 'doors'
  // The editor's buildings are whole until a floor is asked for.
  const [floorAsked, setFloorAsked] = useState<'floor' | 'outdoors'>()
  const floorsOpen = floorAsked === 'floor' || inLayers('floors')
  const [opened, setOpened] = useState<OfficeRef | undefined>(() => {
    const [group, person] = [params.get('group'), params.get('person')]
    return !browsing ? undefined : group ? { group } : person ? { person } : undefined
  })
  const [asVisitor, setAsVisitor] = useState(false)
  const triedWalk = useRef<
    | { from?: Destination; to?: Destination | ModelRoom | CampusMark; profile: Profile; via: boolean; shown: boolean }
    | undefined
  >(undefined)
  const setPicks = useAtomSet(pickListAtom)
  // A person's entry comes from their own profile, so it is only shown.
  const inEditor = editor === 'offices' && !asVisitor && !(opened && 'person' in opened)
  const [takeRoom, setTakeRoom] = useState<(place: OfficePlace) => boolean>()
  const [status, setStatus] = useState<Status>('outline')
  const theatreShows = useAtomValue(theatreAtom)
  const [doors, setDoors] = useState<DoorDisplay>({ showRooms: true, framePassages: true })
  const [vestibuleMode, setVestibuleMode] = useState<VestibuleMode>('plan')
  const [profile, setProfile] = useState<Profile>(saved?.profile ?? 'walk')
  const [routing, setRouting] = useState(!!saved || openDirections || editor === 'walk')
  const [from, setFrom] = useState<Destination | undefined>(saved?.from)
  // Only a directory destination can be passed to the routing worker.
  const [selection, setSelection] = useState<Destination | ModelRoom | CampusMark | undefined>(saved?.to)
  const placing = editor === 'places'
  const editedPlace = useAtomValue(placeToolAtom).id
  const to = selection && !isMark(selection) && 'name' in selection ? selection : undefined
  const located = selection && 'number' in selection ? selection : undefined
  // The room asked for, when directions lead to the one it is entered through.
  const [asked, setAsked] = useState<ModelRoom | CampusMark>()
  const inside = asked && !isMark(asked) && to && offices.data?.wayIn(asked) === to ? asked : undefined
  const marks = useRead(editor ? editedMarksAtom : marksAtom).data
  const [safety, setSafety] = useState(false)
  // The campus of another year, from the outside. Off until someone asks, and over once they go on to something else.
  const [pastYear, setPastYear] = useState<number>()
  const mark = placing
    ? marks?.find((item) => item.id === editedPlace)
    : selection && isMark(selection)
      ? selection
      : undefined
  // The rest are found by a search, and one that is chosen shows.
  const keptMark = (mark ?? (asked && isMark(asked) ? asked : undefined))?.id
  const ownLabelsOff = useAtomValue(labelsOffAtom)
  const labelsOff = editor ? undefined : ownLabelsOff
  const visible = useMemo(
    () => marks && plainMarks(marks, keptMark, safety, labelsOff),
    [marks, keptMark, safety, labelsOff],
  )
  const [marksOn, reservedOn] = [inLayers('marks'), inLayers('reserved')]
  const editorMarks = useMemo(
    () => (editor && marks ? marksShown(marks, { marks: marksOn, reserved: reservedOn }, keptMark) : undefined),
    [editor, marks, marksOn, reservedOn, keptMark],
  )
  const { endOf, waiting: measuringEnd } = useMarkEnds(routing || (!!mark && !placing), walkingCampus)
  const markStop = mark && endOf(mark)
  const askedStop = asked && isMark(asked) && to ? endOf(asked) : undefined
  const beside = askedStop && to && keyOf(askedStop.place) === keyOf(to) ? askedStop : undefined
  const entered = located && offices.data?.wayIn(located)
  const shownEnd = entered ?? (markStop && indoors(markStop.place) ? markStop.place : undefined)
  const [index, setIndex] = useState<number>()
  const [sheet, setSheet] = useState<{ state: 'collapsed' | 'half'; id: number }>({
    state: openDirections || openStats || browsing || studying || editor ? 'half' : 'collapsed',
    id: 0,
  })
  const [stop, setStop] = useState(saved?.stop)
  const [slower, setSlower] = useState(false)
  const [shelter, setShelter] = useState(saved?.shelter ?? false)
  const [help, setHelp] = useState<HelpMode>()
  const [changedStep, setChangedStep] = useState(false)
  const [closed, setClosed] = useState(saved?.out)
  const [viaOutside, setViaOutside] = useState(saved?.via ?? false)
  // Asked about only while something on campus opens, shuts or is blocked off by the clock.
  const [leaving, setLeaving] = useState(saved?.at)
  const { rules, campusRules, timed, areas, fences, shut } = useCampusRules({
    editing: !!editor,
    leaving,
    closed,
    network: campus.network,
  })
  const tapAccess = useTapAccess()
  const [ownExclusions, setExcludedEntrances] = useState<ReadonlySet<string>>(new Set())
  const [avoiding, setAvoiding] = useState<ReadonlySet<string>>(saved?.excluded ?? new Set())
  const excludedEntrances = useMemo(() => new Set([...ownExclusions, ...avoiding]), [ownExclusions, avoiding])
  const [review, setReview] = useState<{ rows: Entrance[]; selected: Entrance }>()
  const [reviewError, setReviewError] = useState('')
  function inspectEntrances() {
    try {
      const rows = reviewEntrances(campus, fitCampus(initialDraft().draft?.project ?? original))
      clearTrip()
      switchView('map')
      setReview({ rows, selected: rows[0] })
      setReviewError('')
      snap('half')
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not review the entrances.')
    }
  }
  const mixed = !!((from && !indoors(from)) || (to && !indoors(to)))
  const sportRoute = [from, to].some((p) => isFacility(p) && p.facility === '14')
  const reviewDrawing = import.meta.env.DEV && new URLSearchParams(location.search).get('review') === '1'
  const [result, run] = useOwnedRun(routeAtom)
  /** The last trip asked for, to say in the editor why it goes the way it does. */
  const [tripAsk, setTripAsk] = useState<RouteAsk>()
  const trip = settledSuccess(result)
  const outline = outlineFor === aim && !trip && !trails && !review
  const problem = failureText(result, 'Could not calculate this route.')
  // A floor and the campus share one angle. Routes and paths outdoors are read from above unless asked.
  const [flatModel, setFlatModel] = useState(requestedView === 'plan')
  const [flatPaths, setFlatPaths] = useState(true)
  const onPaths = trails || !!review || !!trip?.overview
  // A followed trip chooses its own: walking from above, a lift or stair at an angle.
  const [flatStep, setFlatStep] = useState<boolean>()
  const flat = flatStep ?? (onPaths ? flatPaths : flatModel)
  // On a phone the panel is a sheet over the map: a found route folds its form away, and following it takes the screen.
  const phone = useIsMobile() && !editor
  const [changing, setChanging] = useState(false)
  const folded = phone && !!trip && !changing
  // The desktop sidebar can use 17.5rem. Allow 30rem for the guide, including the map controls.
  // Measure a rem independently of the panel so folding it cannot undo the decision.
  const textScale = useRef<HTMLSpanElement>(null)
  const rem = useElementSize(textScale).width || 16
  const tight = useMediaQuery(`(width < ${47.5 * rem}px), (height < ${34 * rem}px)`)
  const following = (phone || (tight && !editor)) && !!trip && index !== undefined && !trails && !guiding
  useFollowing(following && phone)
  const originalGuide = useMemo(() => trip && tripGuide(trip.steps, trip.floors), [trip])
  const guideSteps = useMemo(() => originalGuide && guideAtPace(originalGuide, slower), [originalGuide, slower])
  function setAngle(above: boolean) {
    if (flatStep !== undefined) setFlatStep(above)
    else if (onPaths) setFlatPaths(above)
    else setFlatModel(above)
  }
  function switchView(next: Mode) {
    const spot = located ?? mark
    if (spot) setSelection((current) => (current === spot ? undefined : current))
    setInterior(undefined)
    setSport(false)
    setReview(undefined)
    setTakeRoom(undefined)
    if (next === 'trails' || trails || next === 'guide' || guiding) snap('collapsed')
    setMode(next)
  }
  /** Shows a floor on the map, coming closer when the map is too far out to see inside. */
  function look(next: Extract<Aim, { storey: DisplayStorey }>) {
    setStoreys((all) => ({ ...all, [venueOf(next.storey)]: next.storey }))
    setFloorAsked('floor')
    setAim(next)
  }
  const distances = useCampusStats(measuring, statsLink, (storey, points) =>
    look({ at: 'inside', storey, points, zoom: 19.4 }),
  )
  /** Opens the walking distances, from the place already selected if it is indoors. */
  function measure(start?: Destination | ModelRoom | CampusMark) {
    clearTrip()
    setRouting(false)
    setFrom(undefined)
    setSelection(undefined)
    switchView('stats')
    if (start && isMark(start) && !onFloor(start)) return
    const drawn = start && ('number' in start || isMark(start))
    const at = start && (drawn ? { storey: start.floor, at: start.at } : spotOf(start))
    distances.stand(at && { ...at, key: drawn ? undefined : keyOf(start) })
    if (at) look({ at: 'inside', storey: at.storey, points: [at.at], zoom: 19.4 })
    else look({ at: 'floor', storey: storeys[seen.venue] })
    snap('half')
  }
  /** Opens the offices and people, at one of them if given, and shows its first room. */
  function openOffices(entry?: OfficeEntry) {
    clearTrip()
    setRouting(false)
    setFrom(undefined)
    setSelection(undefined)
    switchView('offices')
    setOpened(entry && officeRef(entry))
    setAsVisitor(!!entry)
    const place = entry && offices.data?.mainOf(entry)
    if (place) showOffice(place)
    snap('half')
  }
  /** Opens the editor at a step, moves between its steps, or closes it. */
  function openEditor(step?: EditorStep) {
    // Try a walk has its walk again after a change in another step.
    if (editor === 'walk' && step !== 'walk')
      triedWalk.current = { from, to: selection, profile, via: viaOutside, shown: !!trip || result.waiting }
    const walk = editor && step === 'walk' ? triedWalk.current : undefined
    if (!step) triedWalk.current = undefined
    clearTrip()
    setFrom(walk?.from)
    setSelection(walk?.to)
    setViaOutside(walk?.via ?? false)
    setProfile(walk?.profile ?? 'walk')
    // A floor stays open between the steps that work on one. The paths frame themselves outdoors.
    const outdoors = (own?: EditorStep) => own === 'paths' || own === 'doors' || own === 'plan'
    if (!editor || outdoors(editor) !== outdoors(step) || step === 'plan') setFloorAsked(undefined)
    setRouting(step === 'walk')
    setOpened(undefined)
    setAsVisitor(false)
    switchView('map')
    // The maps of the plan go as far as the province.
    if (editor === 'plan' && step !== 'plan') setAim({ at: 'campus' })
    setEditor(step)
    if (walk?.shown && walk.to && !isMark(walk.to) && 'name' in walk.to)
      directions(walk.from, walk.to, walk.profile, walk.via)
    // Between steps the workspace itself decides what a phone shows.
    if (editor && step) setSheet(sheet)
    else snap(step ? 'half' : 'collapsed')
  }
  function editOffice(id?: string) {
    const group = id ? offices.data?.group(id) : undefined
    // One just added is not in the last read yet. It was added at the room already chosen.
    if (group || !id) openOffices(group && { group })
    setOpened(id ? { group: id } : undefined)
    setAsVisitor(false)
  }
  // An office's rooms on one floor, shown together. It lasts while the first of them is chosen.
  const [foundRooms, setFoundRooms] = useState<readonly OfficePlace[]>()
  function findRooms(rooms: readonly OfficePlace[]) {
    const [first] = rooms
    if (rooms.length < 2) return first && showOffice(first)
    setSelection(first)
    setFoundRooms(rooms)
    const spots = rooms.flatMap((place) =>
      'number' in place ? { storey: place.floor as Storey, at: place.at } : (spotOf(place) ?? []),
    )
    if (spots.length) look({ at: 'inside', storey: spots[0].storey, points: spots.map(({ at }) => at), zoom: 20.6 })
    snap('collapsed')
  }
  function showOffice(place: OfficePlace) {
    setSelection(place)
    setFoundRooms(undefined)
    if ('number' in place) look({ at: 'inside', storey: place.floor, points: [place.at], zoom: 20.6 })
    else goTo(place)
  }
  /** The library's study rooms, on the floor that has most of them. */
  function openStudyRooms() {
    clearTrip()
    setRouting(false)
    setFrom(undefined)
    setSelection(undefined)
    switchView('study')
    look(studyAim(campus))
    snap('half')
  }
  function showStudyRoom(number: string) {
    const place = (['2', '3'] as const).flatMap((floor) => campus.directory.pick(number, floor) ?? [])[0]
    if (!place) return
    setSelection(place)
    const spot = spotOf(place)
    if (spot) look({ at: 'inside', storey: spot.storey, points: [spot.at], zoom: 20.6 })
    snap('half')
  }
  const ends = useMemo(() => walkEnds(campus, distances.walk), [campus, distances.walk])
  function walkDirections() {
    if (!ends) return
    const [a, b] = ends
    setFrom(a)
    setSelection(b)
    setProfile(distances.profile)
    setRouting(true)
    setViaOutside(false)
    directions(a, b, distances.profile, false)
  }
  function locateRoom(item: ModelRoom, focus = true) {
    switchView('map')
    setSelection(item)
    if (focus) look({ at: 'inside', storey: item.floor, points: [item.at], zoom: 20.6 })
    snap('collapsed')
  }
  function showMark(item: CampusMark, focus = true) {
    clearTrip()
    switchView('map')
    setSelection(item)
    if (focus) lookAt(item)
    snap('half')
  }
  function lookAt(item: CampusMark) {
    if (onFloor(item)) look({ at: 'inside', storey: item.floor, points: [item.at], zoom: 20.6 })
    else setAim({ at: 'ground', point: item.at })
  }
  /** Directions lead beside a mark, at a place they know. */
  function walkToMark(item: CampusMark) {
    const stop = endOf(item)
    if (!stop) return
    setAsked(item)
    pick(stop.place)
  }
  function goTo(place: Destination) {
    const at = spotOf(place)
    if (at) look({ at: 'inside', storey: at.storey, points: [at.at], zoom: 19.4 })
  }
  function inspectEntrance(entry: Entrance) {
    switchView('map')
    if (entry.descent) {
      setSelection(undefined)
      look({ at: 'inside', storey: entry.floor, points: [[entry.x, entry.z]], zoom: 20.4 })
    } else {
      setSelection(entry.door)
      goTo(entry.door)
    }
    snap('collapsed')
  }
  const openSport = () => openFacility()
  function openFacility(code?: '14' | '11', number?: string, focus = true) {
    clearTrip()
    setRouting(false)
    setFrom(undefined)
    setSelection(undefined)
    setViaOutside(false)
    switchView('map')
    setRoom(number)
    if (code) {
      setInterior(code)
      const place = number ? facilityPlace(campus.network, number) : undefined
      if (!place) look({ at: 'floor', storey: storeys[code] })
      else if (focus) goTo(place)
    } else {
      setSport('exterior')
      setAim({ at: 'sport' })
    }
    snap('collapsed')
  }
  function toggleEntrance(room: string) {
    if (avoiding.has(room)) {
      setAvoiding(new Set([...avoiding].filter((item) => item !== room)))
      return
    }
    const next = new Set(ownExclusions)
    if (next.has(room)) next.delete(room)
    else next.add(room)
    setExcludedEntrances(next)
  }
  function snap(state: 'collapsed' | 'half') {
    setSheet((previous) => ({ state, id: previous.id + 1 }))
  }
  const guide = useGuide(
    campus,
    guiding,
    params.get('view') === 'site' || params.get('sheet') === 'site' ? 'site' : 'directory',
    () => snap('collapsed'),
  )
  // Heights are read once a walk is on screen: the campus map itself needs none of them.
  const ground = useRead(trails || trip?.overview ? groundAtom : groundIdle).data
  const outdoor = useTrailPlanner(editedNetwork ?? campus.network, () => snap('collapsed'), ground)
  const profileOf = trip?.overview?.walks
  const tripProfile = useMemo(
    () =>
      ground && profileOf
        ? joinProfiles(profileOf.filter((w) => w.length > 1).map((w) => walkProfile(w, ground)))
        : undefined,
    [ground, profileOf],
  )
  const [spot, setSpot] = useState<XY>()
  function clearTrip() {
    awaitingViewer.current = false
    restoreStep.current = undefined
    setChangedStep(false)
    setHelp(undefined)
    run(Atom.Reset)
    view.current?.clearRoute()
    setIndex(undefined)
    setFlatStep(undefined)
  }
  function leaveDirections() {
    clearTrip()
    setSlower(false)
    setShelter(false)
    setStop(undefined)
    setAvoiding(new Set())
    setClosed(undefined)
    setFrom(undefined)
    setRouting(false)
    setViaOutside(false)
    setChanging(false)
  }
  function choose(place?: Destination, start = false) {
    clearTrip()
    if (start) setFrom(place)
    else setSelection(place)
    if (place) {
      switchView('map')
      if (indoors(place)) goTo(place)
      else {
        if (!routing && !start && isFacility(place)) return openFacility(place.facility, place.id)
        if (!routing && !start && place.id === forestryNode) return openFacility('11')
        if (!routing && !start && place.id === sportRoom) {
          openSport()
          snap('half')
          return
        }
        if (isFacility(place)) goTo(place)
        else if (aim.at !== 'campus') setAim({ at: 'campus' })
      }
      snap('half')
      // Both ends are known, so there is nothing left to ask.
      const [a, b] = start ? [place, to] : [from, place]
      if (phone && a && b && (routing || start)) directions(a, b)
    }
  }
  function directions(
    a = from,
    b = to,
    preference = profile,
    via = viaOutside,
    preferLift = lift,
    time: string | null = leaving ?? null,
    lessOutside = shelter,
  ) {
    if (!a || !b || !view.current) return
    const outside = usesOutdoorPaths(a, b, via)
    // A stop belongs to the two ends it was chosen between, not to the next destination.
    const sameWalk = a === from && b === to && (!tripAsk || (tripAsk.from === a && tripAsk.to === b))
    submitRoute({
      view: view.current,
      campus: walkingCampus,
      from: a,
      to: b,
      profile: preference,
      outside,
      shelter: lessOutside,
      stop: sameWalk && !outside ? stop : undefined,
      excludedEntrances,
      lift: preferLift,
      at: time ? readCampusTime(time) : undefined,
      rules,
    })
  }
  function submitRoute(ask: RouteAsk) {
    switchView('map')
    clearTrip()
    run(ask)
    setTripAsk(ask)
    setStop(ask.stop)
    setChanging(false)
    snap(!phone && ask.outside && ask.profile === 'walk' ? 'collapsed' : 'half')
  }
  function startExample(a: Destination, b: Destination, via = false) {
    setFrom(a)
    setSelection(b)
    setRouting(true)
    setViaOutside(via)
    setProfile('walk')
    directions(a, b, 'walk', via)
  }
  const facilityStop =
    interior && !reviewDrawing
      ? facilityPlace(campus.network, room ?? (interior === '11' ? '11-121' : '14-206'))!
      : interior === '11'
        ? forestryStop(campus.network)
        : sportStop
  function directionsToFacility() {
    clearTrip()
    setRouting(true)
    setProfile('walk')
    setSelection(facilityStop)
    switchView('map')
    snap('half')
  }
  const facilityName = interior === '11' ? '11 · Enhanced Forestry Laboratory' : '14 · Northern Sport Centre'
  const facilityExcluded = interior === '14' && excludedEntrances.has(sportRoom)
  const leaveInterior = () => {
    if (interior === '14') return openSport()
    goOutside()
  }
  function openBuilding(id: string) {
    // A building opens in the editor only with a floor.
    if (seen.outside || (editor && !floorsOpen)) {
      setAim({ at: 'outside', building: id })
      return snap('collapsed')
    }
    if (studying && id === '05') return look(studyAim(campus))
    if ((id === '14' || id === '11') && !measuring && !editor) return openFacility(id)
    if (id === '14' || id === '11') return look({ at: 'floor', storey: storeys[id] })
    const label = drawing?.labels.find((l) => l[0] === id)
    if (!label) return
    // A building that does not reach the floor on show opens on its own first one.
    const floors = campus.manifest.buildings?.find((b) => b.id === id)
    const shown = storeys.main === '5' ? '4' : (storeys.main as Floor)
    const floor = floors && !floors.floors.includes(shown) ? floors.initial : shown
    if (!measuring && !browsing) switchView('map')
    if (storeys.main === '5' && fifthBuilding(id)) look(fifthAim(id))
    else look({ at: 'inside', storey: floor, points: [[label[1] / 1000, label[3] / 1000]] })
    snap('collapsed')
  }
  const bookstore = campus.directory.pick('07-240', '1')
  function showStep(i?: number) {
    if (!trip) return
    switchView('map')
    setFlatStep(i === undefined ? undefined : !guideSteps![i].to)
    setIndex(i)
    frameTrip(trip, i)
    snap(phone && i === undefined ? 'half' : 'collapsed')
  }
  /** Turns to the floor a step is on; the outdoor part of a trip frames itself. */
  function frameTrip(shown: NonNullable<typeof trip>, i?: number) {
    const { steps: lines, stretches } = shown.floors
    const line = i === undefined ? undefined : lines[i]
    const first = line ?? (i === undefined ? stretches[0] : undefined)
    // Direct trips to a door can have no hallway. Following the outdoor
    // crossing should still reveal the correct entrance after a floor change.
    const outside =
      i === undefined ? (shown.overview?.approaches[0] ?? shown.overview?.drawnWalks[0]) : shown.overview?.sections[i]
    const level = first?.storey ?? outside?.opens ?? outside?.levels[0]
    if (level) setStoreys((all) => ({ ...all, [venueOf(level)]: level }))
    // The map follows a step itself.
    if (shown.overview || i !== undefined) return
    const points = stretches.filter((s) => venueOf(s.storey) === venueOf(first!.storey)).flatMap((s) => s.points)
    if (first && points.length)
      setAim({ at: 'inside', storey: first.storey, points: points.map(([x, z]) => [x, z]), zoom: 19.4 })
  }
  const pick = (place: Destination) => choose(place, routing && !!to && !from)
  // The map keeps its place, floors and drawings when editing moves it into the workspace.
  const [stage] = useState(() => {
    const node = document.createElement('div')
    node.className = 'absolute inset-0'
    return node
  })
  const mount = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return
      try {
        const mounted = campus.mount(
          element,
          setStatus,
          () => {},
          () => {},
          setDrawing,
        )
        view.current = mounted
        return () => {
          mounted.dispose()
          view.current = null
        }
      } catch {
        setStatus('unavailable')
      }
    },
    [campus],
  )
  const replay = useEffectEvent(() => {
    if (!awaitingViewer.current || !saved || !view.current) return
    directions()
    restoreStep.current = saved.index
  })
  useEffect(() => {
    // Directions need the visitor's graph, not the drawing it could not open.
    if (status === 'ready' || status === 'failed') replay()
  }, [status])
  const present = useEffectEvent(() => {
    if (!trip) return
    const i = restoreStep.current
    restoreStep.current = undefined
    const resume = resumeInstruction(guideSteps!, i, saved?.stepRef)
    if (resume !== undefined) showStep(resume)
    else {
      if (i !== undefined) setChangedStep(true)
      frameTrip(trip)
    }
  })
  useEffect(() => {
    if (trip) present()
  }, [trip])
  /** A link to one place opens as if it had just been found, or chosen as the start. */
  const arrive = useEffectEvent(() => {
    if (!arrival || editor) return
    if ('from' in arrival) {
      setFrom(arrival.from)
      setRouting(true)
      goTo(arrival.from)
      snap('half')
    } else if ('number' in arrival.room) {
      locateRoom(arrival.room)
      snap('half')
    } else choose(arrival.room)
  })
  useEffect(() => arrive(), [])
  // Its address goes with the place it named.
  const syncArrival = useEffectEvent(() => {
    const named = 'from' in (arrival ?? {}) ? from : shownPlace
    const query = new URLSearchParams(window.location.search)
    if (!arrival || trip || result.waiting || !(query.has('room') || query.has('from'))) return
    if (!named || Object.values(arrival)[0] === named) return
    for (const key of ['room', 'floor', 'from']) query.delete(key)
    writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => syncArrival(), [from, selection])
  const syncLink = useEffectEvent(() => {
    if (editor || awaitingViewer.current || result.waiting || (!linked.current && !trip)) return
    const query = routeParams(
      window.location.search,
      trip && from && to
        ? {
            from,
            to,
            profile,
            lift: sportRoute && lift,
            via: viaOutside,
            excluded: excludedEntrances,
            index,
            at: leaving,
            out: closed,
            shelter: trip.alternative?.shelter === false,
            stop: trip.stop?.key,
            stepRef: (index !== undefined && guideSteps && instructionRef(guideSteps, index)) || undefined,
          }
        : undefined,
    )
    linked.current = !!trip
    if (query.toString() !== window.location.search.slice(1))
      writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => {
    syncLink()
  }, [trip, index, result.waiting])
  // The walking distances keep their place in the address while they are open.
  const measured = useRef(false)
  const syncStats = useEffectEvent(() => {
    if (!measuring && !measured.current) return
    measured.current = measuring
    const query = statsParams(window.location.search, measuring ? distances.link : undefined)
    if (query.toString() !== window.location.search.slice(1))
      writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => {
    syncStats()
  }, [measuring, distances.link])
  // A link or a reload comes back to the study rooms.
  const syncStudy = useEffectEvent(() => {
    const search = window.location.search
    const query = studyParams(search, studying ? study.options : undefined)
    if (query.toString() !== new URLSearchParams(search).toString())
      writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => {
    syncStudy()
  }, [studying, study.options.duration, study.options.after])
  // A reload comes back to the step, and to the office being edited.
  const syncEditor = useEffectEvent(() => {
    const query = new URLSearchParams(window.location.search)
    if (!editor && !query.has('edit')) return
    for (const key of ['view', 'edit', 'group', 'person']) query.delete(key)
    if (editor) query.set('edit', editor)
    if (editor === 'offices') for (const [key, value] of Object.entries(opened ?? {})) query.set(key, value)
    if (query.toString() !== window.location.search.slice(1))
      writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => {
    syncEditor()
  }, [editor, opened])
  const activeRow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (index !== undefined) activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  // The floor a lift or stair leaves gives way to the one it reaches.
  const transfer = index === undefined ? undefined : originalGuide?.[index]
  const previewFloor = useLanding(transfer, (level) => setStoreys((all) => ({ ...all, [venueOf(level)]: level })))
  const tripFloors = visited(trip?.floors)
  const storey = storeys[seen.venue]
  const here = seen.inside ? storey : undefined
  const besideFloor = useMemo(
    () => (visible && here && seen.venue === 'main' ? withoutOver(visible, here, keptMark) : visible),
    [visible, here, seen.venue, keptMark],
  )
  const plainCampus =
    mode === 'map' && aim.at === 'campus' && !routing && !editor && !review && !sport && !interior && !selection
  if (pastYear !== undefined && !plainCampus) setPastYear(undefined)
  const historyRead = useRead(pastYear === undefined ? campusHistoryIdle : campusHistoryAtom)
  const past = useMemo(
    () =>
      pastYear !== undefined && historyRead.data
        ? { read: historyRead.data, year: pastYear, onYear: setPastYear, onClose: () => setPastYear(undefined) }
        : undefined,
    [pastYear, historyRead.data],
  )
  function openYears() {
    clearTrip()
    setSelection(undefined)
    goOutside()
    setPastYear(FIRST_YEAR)
  }
  const outsideLabel = seen.agora ? 'Agora steps' : seen.outside ? 'Buildings from outside' : 'Campus outdoors'
  function goOutside() {
    if (floorAsked) setFloorAsked('outdoors')
    if (!measuring && !browsing && !studying) switchView('map')
    setIndex(undefined)
    setFlatStep(undefined)
    setAim({ at: 'campus' })
    snap('collapsed')
  }
  function showFloor(value: DisplayStorey, building?: FifthBuilding) {
    if (value !== '5' && isLanding(transfer, value)) return previewFloor(value)
    if ((mode !== 'map' && !measuring && !browsing && !studying) || review || sport) switchView('map')
    const spot = located ?? mark
    if (spot && spot.floor !== value) setSelection(undefined)
    if (room && destinations.find((d) => d.id === room)?.level !== value) setRoom(undefined)
    if (!trip && !routing && indoors(to) && to.floor !== value) setSelection(undefined)
    if (value === '5' && (building || (here !== '4' && here !== '5'))) look(fifthAim(building ?? '04'))
    else look({ at: 'floor', storey: value })
    snap('collapsed')
  }
  /** Opens a floor in the editor, or puts the walls and roofs back on where the map is. */
  function openFloors(open: boolean) {
    if (open && !seen.close) return showFloor(storey)
    setFloorAsked(open ? 'floor' : 'outdoors')
  }
  function hit(target: FloorHit) {
    // The places' own editor takes what is tapped on the map.
    if (placing || editor === 'plan') return
    if ('go' in target) return showFloor(target.go)
    // The rooms are only there to see while the paths are edited.
    if (pathEditor) return
    if ('mark' in target) {
      if (trip) return
      if (routing) walkToMark(target.mark)
      else showMark(target.mark, false)
      return
    }
    if (target.unlisted) {
      if (room) setRoom(undefined)
      if (!routing && !trip && selection) choose()
      return
    }
    if (inEditor) {
      const place =
        venueOf(target.storey) === 'main'
          ? (campus.directory.pick(target.room, target.storey as Floor) ??
            campus.modelRooms.find((r) => r.number === target.room && r.floor === target.storey))
          : facilityPlace(campus.network, target.room)
      if (!place) return
      setSelection(place)
      if (takeRoom?.(place)) setTakeRoom(undefined)
      snap('half')
      return
    }
    if (venueOf(target.storey) !== 'main') {
      const place = facilityPlace(campus.network, target.room)
      if (!place) return
      if (routing) pick(place)
      else openFacility(place.facility, place.id, false)
      return
    }
    const place: OfficePlace | undefined =
      campus.directory.pick(target.room, target.storey as Floor) ??
      campus.modelRooms.find((r) => r.number === target.room && r.floor === target.storey)
    if (!place || trip) return
    const front = offices.data?.frontOf(place) ?? place
    if (!('number' in front)) pick(front)
    else if (!routing) locateRoom(front, false)
    else if (!('number' in place)) pick(place)
    else {
      const way = offices.data?.wayIn(place)
      if (!way) return
      if (to || !from) setAsked(place)
      pick(way)
    }
  }
  /** What a tap on several things may have meant, as far as this step has a use for it. */
  function several(taps: readonly Tap[], at: XY, openArea: (id: string) => void) {
    if ((editor !== 'offices' && editor !== 'walk') || trip) return false
    const items = taps.flatMap((tap): PickItem[] => {
      if ('area' in tap) {
        const area = areas.find((a) => a.id === tap.area)
        return area
          ? [{ id: area.id, kind: 'Blocked area', name: area.name, icon: Construction, open: () => openArea(area.id) }]
          : []
      }
      if ('mark' in tap) {
        const { id, name, kind } = tap.mark
        // An office is given rooms, not marks.
        return inEditor ? [] : [{ id, kind: markKinds[kind].label, name, icon: MapPin, open: () => hit(tap) }]
      }
      return tap.unlisted
        ? []
        : [{ id: tap.room, kind: 'Room', name: tap.room, icon: DoorClosed, open: () => hit(tap) }]
    })
    setPicks(items.length > 1 ? { at, items } : undefined)
    if (items.length === 1 && taps.length > 1) items[0].open()
    return items.length > 0
  }
  const floorItems: ActionMenuItem[] = [
    { type: 'label', id: 'venue', label: venueNames[seen.venue] },
    ...storeysOf(seen.venue, campus.floors, showFifth).map(
      (value): ActionMenuItem => ({
        id: value,
        label: storeyName(value),
        description: value === '5' ? 'Developer · 04, 08, 10' : tripFloors.has(value) ? 'On this route' : undefined,
        radio: true,
        checked: value === here,
        onSelect: () => showFloor(value),
      }),
    ),
    { type: 'separator', id: 'outdoors-rule' },
    {
      id: 'campus',
      label: 'Campus outdoors',
      radio: true,
      checked: !here && !seen.agora && !(seen.outside && !editor),
      onSelect: goOutside,
    },
  ]
  if (editor && here && !trip)
    floorItems.push({
      id: 'whole',
      label: 'Whole buildings',
      description: 'Close the floor and stay here',
      onSelect: () => {
        setLayers((now) => switchLayer(now, 'floors', false))
        openFloors(false)
      },
    })
  if (!trip && !routing && !editor)
    floorItems.push({
      id: 'outside',
      label: 'Buildings from outside',
      description: 'Keep the walls and roofs on when you zoom in',
      radio: true,
      checked: !here && !!seen.outside,
      onSelect: () => {
        if (!measuring) switchView('map')
        setFlatModel(false)
        setAim({ at: 'outside' })
        snap('collapsed')
      },
    })
  if (!trip && !routing)
    floorItems.push({
      id: 'agora',
      label: 'Agora steps',
      description: 'View the courtyard and building front in 3D',
      onSelect: () => {
        if (!measuring) switchView('map')
        setFlatModel(false)
        setAim({ at: 'agora' })
        snap('collapsed')
      },
    })
  if (here)
    floorItems.push(
      { type: 'separator', id: 'doors-rule' },
      {
        id: 'passage-doors',
        label: 'Frame passage doors',
        description: 'Show blue panels between wall ends',
        checked: doors.framePassages,
        onSelect: () => setDoors((d) => ({ ...d, framePassages: !d.framePassages })),
      },
      {
        id: 'room-doors',
        label: 'Show room doors',
        description: 'Hidden doors still work in directions',
        checked: doors.showRooms,
        onSelect: () => setDoors((d) => ({ ...d, showRooms: !d.showRooms })),
      },
    )
  if (here === '5')
    floorItems.push({
      id: 'compare-fourth',
      label: 'Show Floor 4 below',
      checked: compareFourth,
      onSelect: () => setCompareFourth(!compareFourth),
    })
  if (here && here !== '5' && seen.venue === 'main')
    floorItems.push(
      { type: 'separator', id: 'vestibules-rule' },
      { type: 'label', id: 'vestibules', label: 'Vestibules' },
      ...(
        [
          ['plan', 'As drawn'],
          ['separate', 'Separate rooms'],
          ['joined', 'Join adjoining rooms'],
        ] as const
      ).map(
        ([mode, label]): ActionMenuItem => ({
          id: 'vestibules-' + mode,
          label,
          description: mode === 'joined' ? 'Only where the destination is clear' : undefined,
          radio: true,
          checked: mode === vestibuleMode,
          onSelect: () => setVestibuleMode(mode),
        }),
      ),
    )
  const standing = measuring && !distances.trip ? distances.standing?.room : undefined
  const chosenPlace = trip ? undefined : interior && room ? facilityPlace(campus.network, room) : (to ?? from)
  const chosenSpot = spotOf(chosenPlace)
  const shownPlace = located ?? chosenPlace
  const combined = shownPlace && offices.data?.combined(shownPlace)
  const together =
    foundRooms?.[0] === shownPlace && foundRooms
      ? {
          also: foundRooms.slice(1).map(placeNumber),
          label: undefined,
        }
      : combined && {
          also: combined.rooms.map(placeNumber).filter((number) => number !== placeNumber(shownPlace)),
          label:
            (combined.group.short ?? combined.group.name) +
            ' · ' +
            (combined.group.front ? placeNumber(shownPlace) : combined.rooms.map(placeNumber).join(', ')),
        }
  const developer = (
    <SidebarSection>
      <DisclosureRow
        title="Developer"
        summary={excludedEntrances.size ? excludedEntrances.size + ' entrances excluded' : undefined}
        defaultOpen={requestedView === 'developer' || excludedEntrances.size > 0 || outline || showPaths || showOutdoor}
        className="text-sm"
        contentClassName="space-y-2 [&>button]:w-full [&>button]:justify-start [&>a]:w-full [&>a]:justify-start"
      >
        {/* The same choice as in the Basemap menu. */}
        <BuildingLookChoice />
        <ToggleRow
          label="Show indoor paths"
          icon={Route}
          tone="violet"
          active={showPaths}
          onClick={() => {
            setShowPaths(!showPaths)
            if (!showPaths) {
              setOutlineFor(undefined)
              if (!here && !trip) showFloor(storey)
              else snap('collapsed')
            }
          }}
        />
        {showPaths &&
          (indoor.error ? (
            <InlineAlert title="Indoor paths unavailable" tone="warning">
              {indoor.error}
              <Button size="xs" variant="outline" onClick={indoor.retry}>
                Retry
              </Button>
            </InlineAlert>
          ) : (
            <>
              <ToggleRow
                label="Colour by type"
                tone="violet"
                active={colourPaths}
                onClick={() => setColourPaths(!colourPaths)}
              />
              {colourPaths ? (
                <ul aria-label="Indoor path colours" className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  {pathTypes.map(({ kind, label, colour }) => (
                    <li key={kind} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={cn('w-5 border-t-2', kind === 'alternate' && 'border-dashed')}
                        style={{ borderColor: colour[dark ? 1 : 0] }}
                      />
                      {label}
                    </li>
                  ))}
                </ul>
              ) : (
                <SegmentedControl
                  size="sm"
                  label="Indoor path type"
                  options={pathOptions}
                  value={pathFilter}
                  onChange={setPathFilter}
                />
              )}
              {!colourPaths && (pathFilter === 'all' || pathFilter === 'main') && (
                <ToggleRow
                  label="Show alternate paths"
                  tone="violet"
                  active={alternatives}
                  onClick={() => setAlternatives(!alternatives)}
                />
              )}
              <p role="status" className="text-xs leading-5 text-muted-foreground">
                {pathStatus(displayedPaths, here, pathFilter, colourPaths)}
              </p>
            </>
          ))}
        <ToggleRow
          label="Show outdoor paths"
          icon={Trees}
          active={showOutdoor}
          onClick={() => setShowOutdoor(!showOutdoor)}
        />
        <Button
          size="sm"
          variant={outline ? 'default' : 'outline'}
          aria-pressed={outline}
          disabled={!drawing || !!trip}
          onClick={() => {
            setOutlineFor(outline ? undefined : aim)
            snap('collapsed')
          }}
        >
          <MapIcon /> City outline
        </Button>
        <ToggleRow
          label="Show Floor 5"
          icon={Building2}
          active={showFifth}
          onClick={() => {
            setShowFifth(!showFifth)
            if (!showFifth) {
              setOutlineFor(undefined)
              showFloor('5')
            } else if (storeys.main === '5') {
              if (here === '5') showFloor('4')
              else setStoreys((all) => ({ ...all, main: '4' }))
            }
          }}
        />
        {showFifth && (
          <>
            <div className="flex gap-1">
              {(['04', '08', '10'] as const).map((code) => (
                <Button
                  key={code}
                  size="sm"
                  variant="outline"
                  className="min-w-0 flex-1 px-1"
                  onClick={() => showFloor('5', code)}
                >
                  Building {code}
                </Button>
              ))}
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              Choose 4, Both or 5 on the map to compare the landings. Estimated stairs follow the plan and the flights
              below. Lift labels refer to Floor 4. The drawings show no Floor 5 lift stop.
            </p>
          </>
        )}
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=buildings&floor=5">
            <Building2 /> Floor 5 plans · 04, 08, 10
          </Link>
        </Button>
        <Button size="sm" variant="outline" disabled={!drawing || !!trip} onClick={() => setEditing(true)}>
          <ScanLine /> Match points
        </Button>
        {trip && <p className="text-xs text-muted-foreground">Clear the route to compare the campus alignment.</p>}
        <Button size="sm" variant="outline" onClick={inspectEntrances}>
          <DoorOpen /> Review entrances{excludedEntrances.size ? ' · ' + excludedEntrances.size + ' excluded' : ''}
        </Button>
        {reviewError && (
          <InlineAlert title="Review unavailable" tone="warning">
            {reviewError}
          </InlineAlert>
        )}
        <Button size="sm" variant="outline" onClick={() => openEditor('offices')}>
          <Pencil /> Edit offices
        </Button>
        <Button size="sm" variant="outline" onClick={() => openEditor('paths')}>
          <Spline /> Edit paths
        </Button>
        <Button size="sm" variant="outline" onClick={() => openEditor('access')}>
          <LockKeyhole /> Edit access
        </Button>
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" asChild>
            <Link to="?view=review">Review map decisions</Link>
          </Button>
        )}
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" asChild>
            <Link to="?view=review&queue=vestibules">Review vestibules</Link>
          </Button>
        )}
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" asChild>
            <Link to="?view=review&queue=surfaces">Review surfaces</Link>
          </Button>
        )}
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" asChild>
            <Link to="?view=review&queue=walls">Label walls</Link>
          </Button>
        )}
      </DisclosureRow>
    </SidebarSection>
  )
  const restrictions = !editor && tripRestrictions(avoiding, closed)
  function clearRestrictions() {
    setAvoiding(new Set())
    setClosed(undefined)
    if (tripAsk && (trip || problem))
      submitRoute({
        ...tripAsk,
        stop: trip ? remainingStop(trip.stop, index) : tripAsk.stop,
        rules: campusRules,
        excludedEntrances: ownExclusions,
      })
  }
  function returnTrip() {
    if (!from || !to) return
    const back = returnWalk(from, to)
    setAsked(undefined)
    setFrom(back.from)
    setSelection(back.to)
    directions(back.from, back.to)
  }
  function removeStop() {
    if (tripAsk) submitRoute({ ...tripAsk, stop: undefined })
  }
  function switchWalk() {
    if (!trip?.alternative) return
    const next = trip.alternative.shelter
    setShelter(next)
    directions(from, to, profile, viaOutside, lift, leaving ?? null, next)
  }
  const alternative = choiceAtPace(
    useMemo(() => comparisonRow(trip?.alternative, ground, tripProfile), [trip, ground, tripProfile]),
    slower,
  )
  const duration = guideSteps?.[0]?.left ?? estimateWalk(trip?.metres ?? 0, 0, slower)
  const service = serviceAdvice(offices.data, to, trip?.departure, duration.seconds / 60)
  const destination = service?.destination ?? to?.name
  const tripSummary = trip && (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div role="status">
          <div className="text-xl font-semibold">{duration.time} walk</div>
          <div className="text-sm tabular-nums text-muted-foreground">
            {trip.metres.toFixed(1)} m · {trip.steps.length} steps
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {!folded && (
            <Button size="xs" variant="outline" onClick={() => showStep()}>
              Overview
            </Button>
          )}
          {/* Nobody else has the edited paths yet. */}
          {!editor && (
            <CopyButton
              className={buttonVariants({ size: folded ? 'sm' : 'xs', variant: 'outline' })}
              text={() => window.location.href}
            >
              <Link2 /> Copy link
            </CopyButton>
          )}
        </div>
      </div>

      {changedStep && <InlineAlert tone="info">{routeChanged}</InlineAlert>}
      {!editor && trip.detour && (
        <InlineAlert tone="info" title="Why this route">
          {trip.detour}
        </InlineAlert>
      )}
      {folded && (
        <Button size="lg" className="w-full text-base" onClick={() => showStep(0)}>
          <Navigation /> Start
        </Button>
      )}
      {alternative && (
        <div className="rounded-lg border bg-background px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium">{alternative.current.label}</span>
            <span className="tabular-nums">{alternative.current.outside}</span>
          </div>
          <p className="pt-1 text-xs text-muted-foreground">{alternative.current.via}</p>
          <ResultRow
            title={alternative.label}
            subtitle={alternative.detail}
            meta={alternative.via}
            trailing="Switch"
            onClick={switchWalk}
          />
        </div>
      )}
      {folded && (
        <>
          <div className="flex items-center gap-3 rounded-lg border p-3">
            <dl className="min-w-0 flex-1 space-y-1 text-sm">
              {(
                [
                  ['From', from],
                  ['To', to],
                ] as const
              ).map(([label, place]) => (
                <div key={label} className="flex gap-2">
                  <dt className="w-10 shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="truncate font-medium">{place?.name}</dd>
                </div>
              ))}
            </dl>
            <Button
              size="sm"
              variant="outline"
              touchSize="lg"
              onClick={() => {
                setChanging(true)
                snap('half')
              }}
            >
              Change
            </Button>
          </div>
        </>
      )}
    </>
  )
  const directionsSection = (
    <SidebarSection
      title={routing ? 'Directions' : 'Find a place'}
      icon={routing ? Route : MapPin}
      className="space-y-3"
      actions={
        routing &&
        (trip || !editor) && (
          <TextButton
            tone="primary"
            className="min-h-6 min-w-6 justify-center"
            onClick={() => {
              if (editor) clearTrip()
              else leaveDirections()
            }}
          >
            {trip ? 'End' : 'Close'}
          </TextButton>
        )
      }
    >
      {folded && tripSummary}
      {routing && !folded && (
        <PlaceInput
          key="from"
          label="Starting point"
          campus={walkingCampus}
          place={from}
          marks={marks?.filter((item) => endOf(item))}
          onMark={(item) => {
            const start = endOf(item)
            if (start) choose(start.place, true)
          }}
          offices={offices.data}
          onChange={(p) => choose(p, true)}
        />
      )}
      {!folded && (
        <PlaceInput
          key={routing ? 'to' : 'find'}
          label={routing ? 'Destination' : 'Find a place'}
          placeholder={routing ? undefined : 'Room, office, person or path'}
          campus={walkingCampus}
          place={selection}
          onLocate={routing ? undefined : locateRoom}
          // Directions offer only what they can lead to.
          marks={routing ? marks?.filter((item) => endOf(item)) : marks}
          onMark={routing ? walkToMark : showMark}
          offices={offices.data}
          onOffice={routing ? undefined : openOffices}
          quick={!routing}
          onChange={(p, inner) => {
            setAsked(inner)
            choose(p)
          }}
        />
      )}
      {routing ? (
        <>
          {inside && to && inside.number !== placeNumber(to) && (
            <p className="text-xs leading-5 text-muted-foreground">
              {inside.number} is entered through {placeNumber(to)}. Directions end there.
            </p>
          )}
          {beside && asked && isMark(asked) && (
            <p className="text-xs leading-5 text-muted-foreground">
              {asked.name}: {endText(beside).replace('Directions', 'directions')}
            </p>
          )}
          {!folded && (
            <>
              <SelectField
                label="Route profile"
                value={profile}
                onChange={(e) => {
                  const next = e.target.value as Profile
                  setProfile(next)
                  if (next !== 'walk') setViaOutside(false)
                  if (trip || result.waiting || problem) directions(from, to, next, next === 'walk' && viaOutside)
                }}
              >
                {campus.profiles.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </SelectField>
              {sportRoute && profile === 'walk' && (
                <ToggleRow
                  label="Use Sport Centre elevator"
                  icon={ArrowUpDown}
                  active={lift}
                  onClick={() => {
                    setLift(!lift)
                    if (trip || result.waiting || problem) directions(from, to, profile, viaOutside, !lift)
                  }}
                />
              )}
              {(timed || !!editor) && (
                <LeavingField
                  value={leaving}
                  onChange={(value) => {
                    setLeaving(value)
                    if (trip || result.waiting || problem)
                      directions(from, to, profile, viaOutside, lift, value ?? null)
                  }}
                />
              )}
              {!mixed && profile === 'walk' && (
                <ToggleRow
                  label="Route via outdoors"
                  icon={Footprints}
                  trailing={<span aria-hidden="true">{viaOutside ? 'On' : 'Off'}</span>}
                  active={viaOutside}
                  onClick={() => {
                    setViaOutside(!viaOutside)
                    if (trip || result.waiting || problem) directions(from, to, profile, !viaOutside)
                  }}
                />
              )}
              {!trip && !result.waiting && !problem && (
                <p className="text-xs leading-5 text-muted-foreground">
                  {profile === 'walk'
                    ? 'Search for rooms, the bus shelter or parking. Tap a walking path on the campus map to choose a point.'
                    : 'Indoor routes only. Door sills and ramp slopes have not been measured on site.'}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  disabled={!from || !to || result.waiting || status === 'unavailable'}
                  onClick={() => directions()}
                >
                  <Route /> {result.waiting ? 'Finding route…' : 'Show route'}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Reverse direction"
                  onClick={() => {
                    clearTrip()
                    setStop(undefined)
                    setAsked(undefined)
                    setFrom(to)
                    setSelection(from)
                  }}
                >
                  <ArrowUpDown />
                </Button>
              </div>
            </>
          )}
          {to && !indoors(to) && to.id === forestryNode && (
            <InlineAlert title="Enhanced Forestry Laboratory" tone="warning">
              Directions end on the L16 path. Arrange access with the lab before visiting.
            </InlineAlert>
          )}
          {problem && (
            <InlineAlert tone="error" title="Route unavailable">
              {problem}
            </InlineAlert>
          )}
          {problem && service && <ExternalLink href={service.url}>Contact {service.name}</ExternalLink>}
          {restrictions && !result.waiting && (
            <div className="space-y-1 text-sm">
              {!trip?.detour && <p>{restrictions}</p>}
              <Button variant="outline" size="sm" onClick={clearRestrictions}>
                Clear trip exclusions
              </Button>
            </div>
          )}
          {problem && tripAsk?.stop && (
            <Button variant="outline" onClick={removeStop}>
              Remove stop
            </Button>
          )}
          {editor && problem && tripAsk && <TripReasons ask={tripAsk} />}
          {trip && (
            <div className="space-y-2">
              {!folded && tripSummary}
              {guideSteps?.[0] && (
                <ToggleRow
                  label="Slower walking pace"
                  tone="primary"
                  active={slower}
                  trailing={<span aria-hidden="true">{slower ? 'On' : 'Off'}</span>}
                  description={
                    <span className="block whitespace-normal text-xs text-foreground">
                      {timeBreakdown(guideSteps[0].left, slower)}
                    </span>
                  }
                  onClick={() => setSlower(!slower)}
                />
              )}
              {service && (
                <div className="space-y-1 rounded-lg border p-3 text-sm">
                  <p className="font-medium">{service.name}</p>
                  <p className="text-muted-foreground">{service.details}</p>
                  <ExternalLink href={service.url}>Check service details</ExternalLink>
                </div>
              )}
              {!editor && to && !indoors(to) && (to.id === forestryNode || to.id === sportRoom || isFacility(to)) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    isFacility(to)
                      ? openFacility(to.facility, to.id)
                      : openFacility(to.id === forestryNode ? '11' : '14')
                  }
                >
                  <Building2 />
                  {reviewDrawing ? 'Review destination interior' : 'Explore destination floor'}
                </Button>
              )}
              {trip.overview && (
                <>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {distanceText(trip.overview.indoorMetres)} indoors · {distanceText(trip.overview.outsideMetres)}{' '}
                    outside
                  </p>
                  {tripProfile && tripProfile.metres > 0 && (
                    <div className="space-y-1">
                      <div className="text-xs font-medium">Slope of the outdoor walk</div>
                      <WalkSlope key={trip.metres} profile={tripProfile} onPoint={setSpot} />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {trip.steps.map(
                      (step, i) =>
                        (i === 0 ||
                          !!(step.floor || step.facility) !==
                            !!(trip.steps[i - 1].floor || trip.steps[i - 1].facility)) && (
                          <Button key={i} size="xs" variant="outline" onClick={() => showStep(i)}>
                            {step.facility
                              ? levels[step.facility.level] + ' · ' + (i === 0 ? 'Start' : 'Finish')
                              : trip.overview?.walks.length === 2
                                ? step.floor
                                  ? 'Through building'
                                  : i === 0 || trip.steps[i - 1].facility
                                    ? 'First walk'
                                    : 'Last walk'
                                : step.floor
                                  ? i === 0
                                    ? 'Indoor start'
                                    : 'Indoor finish'
                                  : 'Outside'}
                          </Button>
                        ),
                    )}
                  </div>
                </>
              )}
              {!editor &&
                tripAsk &&
                offerStop(from, to, tripAsk.outside, trip.stop ? undefined : index) &&
                (trip.stop ? (
                  <div className="space-y-1">
                    <p className="text-sm">{trip.stop.label}</p>
                    <Button variant="outline" size="sm" onClick={removeStop}>
                      Remove stop
                    </Button>
                  </div>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setHelp('stop')}>
                    Washroom on the way
                  </Button>
                ))}
              <TripNotices notices={trip.notices} />
              {editor && tripAsk && <TripReasons ask={tripAsk} trip={trip} />}
              {trip.warnings.length > 0 && (
                <InlineAlert tone="warning" title="Access">
                  {trip.warnings.join(' ')}
                </InlineAlert>
              )}
              {editor && !!trip.checks?.length && (
                <InlineAlert tone="info" title="To check on site · Visitors don’t see this">
                  <ul className="space-y-1">
                    {trip.checks.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </InlineAlert>
              )}
              {guideSteps?.map((step, i) => {
                const { title, detail } = instructionRow(step)
                return (
                  <div key={i} ref={i === index ? activeRow : undefined}>
                    <ResultRow
                      leading={step.door && <DoorOpen className="size-4" aria-hidden="true" />}
                      accent="theme"
                      title={title}
                      subtitle={detail && <span className={i === index ? 'text-foreground' : undefined}>{detail}</span>}
                      selected={i === index}
                      onClick={() => showStep(i)}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
        <>
          {!(mark && noDirections(mark.kind)) && (
            <div className="flex flex-wrap gap-2">
              <Button
                className="flex-1"
                disabled={!!mark && !markStop}
                onClick={() => {
                  if (mark) {
                    setAsked(mark)
                    setSelection(markStop?.place)
                  } else if (located) {
                    setAsked(located)
                    setSelection(entered)
                  }
                  setRouting(true)
                }}
              >
                <Route /> Directions
                {shownEnd && placeNumber(shownEnd) !== located?.number ? ' to ' + placeNumber(shownEnd) : ''}
              </Button>
              {(to ?? entered) && (
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setFrom(to ?? entered)
                    setSelection(undefined)
                    setRouting(true)
                  }}
                >
                  <MapPin /> Start here
                </Button>
              )}
            </div>
          )}
          {mark && (
            <p className="text-xs leading-5 text-muted-foreground">
              {noDirections(mark.kind)
                ? 'Directions never lead here.'
                : markStop
                  ? endText(markStop)
                  : measuringEnd
                    ? 'Finding the closest room…'
                    : 'No mapped walk reaches this spot.'}
            </p>
          )}
          {selection && ((mark && onFloor(mark)) || 'number' in selection || spotOf(to)) && (
            <Button variant="outline" className="w-full" onClick={() => measure(selection)}>
              <ChartColumn /> Nearest washroom and way out
            </Button>
          )}
          {!selection && (
            <p className="text-xs leading-5 text-muted-foreground">
              {(
                campus.directory.count +
                destinations.length +
                campus.modelRooms.filter((r) => !r.listed).length
              ).toLocaleString('en-CA')}{' '}
              rooms and places indoors. You can also select a building number on the campus map
              {showOutdoor && ', or a path'}.
            </p>
          )}
        </>
      )}
      {!trip && !result.waiting && !from && !selection && (
        <div className="flex flex-col items-start gap-2">
          {bookstore && (
            <TextButton onClick={() => startExample(campus.network.anchor('P01'), bookstore)}>
              Try Bus shelter → Bookstore
            </TextButton>
          )}
          {bookstore && (
            <TextButton onClick={() => startExample(bookstore, campus.example[1], true)}>
              Try Bookstore → {campus.example[1].name} via outdoors
            </TextButton>
          )}
          <TextButton onClick={() => startExample(campus.example[0], campus.example[1])}>
            Try {campus.example[0].name} → {campus.example[1].name}
          </TextButton>
        </div>
      )}
    </SidebarSection>
  )
  const theatre = !!here && here !== '5' && seen.venue === 'main' && campus.hasSteps(here as Floor)
  const directionsPanel = (
    <>
      {directionsSection}
      {(theatre || !routing) && (
        <SidebarSection className="space-y-2">
          {theatre && (
            // The same choice as in the Basemap menu.
            <TheatreChoice />
          )}
          {!routing && (
            <ToggleRow
              label="Show safety points and reserved parking"
              active={safety}
              onClick={() => setSafety(!safety)}
            />
          )}
          {!routing && (
            <ToggleRow
              label="Show the campus through the years"
              description={pastYear === undefined ? 'What opened when, from 1994 to the 2040 plan' : undefined}
              active={pastYear !== undefined}
              onClick={() => (pastYear === undefined ? openYears() : setPastYear(undefined))}
            />
          )}
          {!routing && <LabelChoice />}
        </SidebarSection>
      )}
      {pastYear !== undefined && (
        <SidebarSection>
          {past ? (
            <Suspense fallback={null}>
              <HistoryPanel history={past.read.history} year={past.year} />
            </Suspense>
          ) : historyRead.error ? (
            <InlineAlert tone="error" title="The years could not be opened">
              {historyRead.error}
            </InlineAlert>
          ) : (
            <InlineAlert tone="info" loading>
              Opening the years…
            </InlineAlert>
          )}
        </SidebarSection>
      )}
      <SidebarSection title="Explore" icon={MapIcon} className="flex flex-col items-start gap-2">
        <Button size="sm" variant="outline" onClick={() => openOffices()}>
          <Users /> Offices and people
        </Button>
        <Button size="sm" variant="outline" onClick={() => measure()}>
          <ChartColumn /> Walking distances
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to={INDOOR_CLASSES_PATH}>
            <CalendarDays /> Class schedule
          </Link>
        </Button>
        <Button size="sm" variant="outline" onClick={openStudyRooms}>
          <CalendarCheck /> Library study rooms
        </Button>
        <Button size="sm" variant="outline" onClick={() => switchView('trails')}>
          <Footprints /> Paths and slopes
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to={INDOOR_LIVE_PATH}>
            <Building2 /> Live building view (simulated)
          </Link>
        </Button>
        <Button size="sm" variant="outline" onClick={openSport}>
          <Building2 />
          14 · Northern Sport Centre
        </Button>
        <Button size="sm" variant="outline" onClick={() => openFacility('11')}>
          <Building2 /> 11 · Enhanced Forestry Laboratory
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=buildings">
            <Building2 /> 02, 12, 19 · Building plans
          </Link>
        </Button>
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" onClick={() => switchView('guide')}>
            <BookOpen /> Campus guide
          </Button>
        )}
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=walk">
            <PersonStanding /> Walk around campus
          </Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=signs">
            <Signpost /> Campus signs
          </Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=photo">
            <Camera /> Match a campus photo
          </Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=photos">
            <Images /> Campus photo map
          </Link>
        </Button>
      </SidebarSection>
      {developer}
      <SidebarSection>
        <DisclosureRow title="About this map" className="text-sm" contentClassName="space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">
            The main campus at 3333 University Way uses UNBC’s Revit model and OpenIndoorMaps floor plans on Mapterhorn
            terrain. The parking canopy at 03 follows the City outline. July 2024 LiDAR supplies ground elevations and
            path slopes. The Sport Centre and Forestry Laboratory exteriors use CAD plans. Door access and step-free
            passage are not surveyed. Path slopes do not show stairs or curbs. Follow posted restrictions and check
            service at amber lift markers.
          </p>
          <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
            <li>
              <ExternalLink href={CITY_URL}>
                Building outlines and fire hydrants under the Open Government Licence – City of Prince George
              </ExternalLink>
            </li>
            <li>
              <ExternalLink href="https://www.openstreetmap.org/copyright">
                Roads © OpenStreetMap contributors, ODbL 1.0
              </ExternalLink>
            </li>
            <li>LidarBC under the Open Government Licence – British Columbia</li>
            <li>UNBC trail map · OpenIndoorMaps · GeoToolkit</li>
          </ul>
          {storeys.main !== '5' && !mixed && !viaOutside && !lowerHall(from) && !lowerHall(to) && (
            <ExternalLink
              href={visitorLink(
                flat,
                storeys.main as Floor,
                profile,
                indoors(to) ? to : undefined,
                indoors(from) ? from : undefined,
              )}
            >
              Open in OpenIndoorMaps
            </ExternalLink>
          )}
        </DisclosureRow>
      </SidebarSection>
    </>
  )
  const openedEntry = opened && offices.data?.find(opened)
  const openedName = openedEntry ? officeName(openedEntry) : 'Offices and people'
  const officeDirectory = (
    <OfficeDirectory
      offices={offices.data}
      error={offices.error}
      retry={offices.retry}
      opened={opened}
      onOpen={(ref) => {
        const entry = ref && offices.data?.find(ref)
        openOffices(entry)
      }}
      onEdit={editor ? editOffice : undefined}
      onShow={(place) => {
        showOffice(place)
        snap('half')
      }}
      onDirections={(place, start) => {
        if (editor) openEditor('walk')
        clearTrip()
        switchView('map')
        setFrom(start ? place : undefined)
        setSelection(start ? undefined : place)
        setRouting(true)
        setViaOutside(false)
        snap('half')
      }}
    />
  )
  const campusButton = (
    <Button
      size="xs"
      variant="outline"
      onClick={() => {
        switchView('map')
        goOutside()
      }}
    >
      <ArrowLeft /> Back to campus
    </Button>
  )
  const backToCampus = <SidebarSection>{campusButton}</SidebarSection>
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title={trails ? 'Paths and slopes' : indoorMap.title}
      subtitle={
        folded && mode === 'map' && !editor && destination ? (
          <span className="block break-words font-medium text-foreground">To {destination}</span>
        ) : (
          indoorMap.place
        )
      }
      icon={trails ? Footprints : Building2}
      hideTitleOnMobile
      back={
        !standaloneSite && (
          <Button variant="ghost" size="icon-xs" asChild>
            <Link to="/dev" aria-label="Back to development pages">
              <ArrowLeft />
            </Link>
          </Button>
        )
      }
    >
      {interior ? (
        <SidebarSection title={facilityName} icon={Building2} className="space-y-3">
          <p className="text-sm">
            {interior === '14'
              ? 'Choose a level and destination for directions. The lobby elevator serves all three levels.'
              : 'Choose a destination on Level 1 or Level 2. Office routes end in the corridor. Directions use the stairs between levels.'}
          </p>
          <InlineAlert
            title={interior === '14' ? 'Check in at reception' : 'Arrange access before visiting'}
            tone="warning"
          >
            {interior === '14' ? 'Some areas require an authorized fob.' : 'Enter only with permission.'}
          </InlineAlert>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={facilityExcluded} onClick={directionsToFacility}>
              <Route /> Directions
            </Button>
            {bookstore && (
              <Button
                size="sm"
                variant="outline"
                disabled={facilityExcluded}
                onClick={() => startExample(bookstore, facilityStop)}
              >
                <Footprints /> From Bookstore
              </Button>
            )}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {room && !reviewDrawing
              ? facilityStop.name
              : 'Select a room or label on the map. Directions are available for listed destinations.'}
          </p>
          <OfficesHere offices={offices.data} place={facilityStop} onOpen={openOffices} />
          <ExternalLink
            href={
              interior === '14'
                ? 'https://www.unbc.ca/northern-sport-centre/facility-access'
                : 'https://www.unbc.ca/enhanced-forestry-lab'
            }
          >
            UNBC access information
          </ExternalLink>
          <Button size="sm" variant="outline" onClick={goOutside}>
            <MapIcon /> Campus map
          </Button>
        </SidebarSection>
      ) : sport ? (
        <SportPanel
          explore={() => openFacility('14')}
          close={goOutside}
          plans={sport === 'plans'}
          change={() => {
            setSport(sport === 'plans' ? 'exterior' : 'plans')
            snap('collapsed')
          }}
          directions={directionsToFacility}
          example={bookstore ? () => startExample(bookstore, sportStop) : undefined}
          excluded={excludedEntrances.has(sportRoom)}
          toggle={() => toggleEntrance(sportRoom)}
        />
      ) : review ? (
        <EntrancePanel
          rows={review.rows}
          selected={review.selected}
          excluded={excludedEntrances}
          select={(selected) => {
            setReview({ ...review, selected })
            snap('collapsed')
          }}
          toggle={(e) => toggleEntrance(e.room)}
          inside={() => inspectEntrance(review.selected)}
          close={() => {
            setReview(undefined)
            snap('half')
          }}
        />
      ) : guiding ? (
        <>
          {backToCampus}
          <GuidePanel guide={guide} />
        </>
      ) : measuring ? (
        <>
          {backToCampus}
          <Suspense fallback={<ListState loading loadingLabel="Opening walking distances…" />}>
            <CampusStatsPanel
              view={distances}
              search={
                <PlaceInput
                  label="Starting point"
                  placeholder="Room or name"
                  campus={campus}
                  indoorsOnly
                  onLocate={(item) => {
                    distances.stand({ storey: item.floor, at: item.at })
                    look({ at: 'inside', storey: item.floor, points: [item.at], zoom: 19.4 })
                  }}
                  onChange={(place) => {
                    const at = spotOf(place)
                    if (!place || !at) return
                    distances.stand({ ...at, key: keyOf(place) })
                    goTo(place)
                  }}
                />
              }
              onDirections={ends && walkDirections}
            />
          </Suspense>
        </>
      ) : browsing ? (
        <>
          {/* An open office or person goes back to the list first. */}
          {!openedEntry && backToCampus}
          {officeDirectory}
        </>
      ) : studying ? (
        <StudyRoomsPanel study={study} back={campusButton} onShow={showStudyRoom} />
      ) : trails ? (
        <>
          {backToCampus}
          <TrailPanel
            plan={outdoor}
            onDirections={() => {
              clearTrip()
              setFrom(outdoor.from)
              setSelection(outdoor.to)
              setRouting(true)
              setViaOutside(false)
              setProfile('walk')
              switchView('map')
              snap('half')
            }}
          />
        </>
      ) : (
        directionsPanel
      )}
      {((interior && !reviewDrawing) || sport === 'exterior') && developer}
    </MapSidebarShell>
  )

  const mapArea = (
    <div
      data-indoor-map
      className="absolute inset-0 overflow-hidden"
      style={{
        top: (interior && reviewDrawing) || guiding || sport === 'plans' ? belowToolbar.marginTop : 0,
        bottom: following ? 0 : 'min(65%, var(--map-mobile-sheet-visible-height, 0px))',
      }}
    >
      {/* This area already ends above the phone's sheet, so what is placed in it does not add the
            sheet's height again. */}
      <MapOverlayRoot className="absolute inset-0">
        {/* The visitor answers directions and gives the campus outline; the map draws its floors. */}
        <span aria-hidden className="invisible pointer-events-none absolute size-4" ref={textScale} />
        <div ref={mount} className="absolute inset-0" inert style={{ visibility: 'hidden' }} data-status={status} />
        {guiding && (
          <GuideDrawing
            guide={guide}
            available={status === 'ready'}
            buildings={[...(drawing?.labels.map((l) => l[0]) ?? []), '14', '11']}
            openBuilding={(id) => {
              if (id === '14') return openSport()
              if (id === '11') return openFacility('11')
              clearTrip()
              setFrom(undefined)
              setSelection(undefined)
              setRouting(false)
              setViaOutside(false)
              openBuilding(id)
            }}
            openPlace={(place, route) => {
              switchView('map')
              if (!route) setFrom(undefined)
              setRouting(route)
              setViaOutside(false)
              choose(place)
              snap(route ? 'half' : 'collapsed')
            }}
          />
        )}
        {interior && reviewDrawing && (
          <Suspense fallback={<p role="status">Opening drawing…</p>}>
            <InteriorExplorer key={interior} code={interior} back={leaveInterior} room={room} />
          </Suspense>
        )}
        {import.meta.env.DEV && sport === 'plans' && <SportPlans back={() => setSport('exterior')} />}
        {!(interior && reviewDrawing) && !guiding && sport !== 'plans' && drawing && (
          <Suspense
            fallback={
              <p role="status" className="grid h-full place-items-center">
                Opening city map…
              </p>
            }
          >
            <CityMap
              campus={campus}
              aim={aim}
              storeys={storeys}
              compareFourth={compareFourth}
              theatre={theatreShows}
              doors={inLayers('doors') ? doors : noDoors}
              vestibuleMode={vestibuleMode}
              drawing={drawing}
              network={editedNetwork ?? campus.network}
              planner={trails ? outdoor : undefined}
              pathEditor={
                pathEditor && (
                  <Suspense fallback={null}>
                    <PathEditLayers step={editor === 'doors' ? 'doors' : 'paths'} onChoose={() => snap('half')} />
                  </Suspense>
                )
              }
              planEditor={
                editor === 'plan' && (
                  <Suspense fallback={null}>
                    <PlanEditLayers onChoose={() => snap('half')} />
                  </Suspense>
                )
              }
              pathView={pathEditor ? floorAsked : undefined}
              editorView={
                editor && {
                  buildings: inLayers('buildings'),
                  floors: floorsOpen,
                  signs: inLayers('signs'),
                  fences: inLayers('fences'),
                  trees: inLayers('trees'),
                  labels: inLayers('labels'),
                  floor: layers.floor,
                  outside: layers.outside,
                  base: layers.base,
                  onBase: (base) => setLayers({ ...layers, base }),
                  quietPaths: editor !== 'walk',
                  quietMarks: marksPassive(editor),
                  onSeveral: several,
                }
              }
              review={review?.selected}
              past={past}
              outline={outline}
              editing={editing}
              indoorPaths={displayedPaths}
              signs={marks}
              fences={fences}
              areas={editor !== 'access' && editor !== 'plan' && inLayers('areas') ? areas : undefined}
              shut={shut}
              accessEditor={
                editor === 'access'
                  ? {
                      layers: (view) => (
                        <Suspense fallback={null}>
                          <AccessEditLayers
                            view={view}
                            onChoose={() => snap('half')}
                            onLook={(storey, points) => look({ at: 'inside', storey, points, zoom: 20.6 })}
                          />
                        </Suspense>
                      ),
                      onTap: (id) => {
                        tapAccess(rules, id)
                        snap('half')
                      },
                    }
                  : undefined
              }
              // Choosing the ends of a walk needs the paths it can start from.
              outdoorPaths={editor ? !trip && inLayers('paths') : showOutdoor || (routing && !trip)}
              onFinishMatching={(saved) => {
                setEditing(false)
                if (saved) setOutlineFor(undefined)
              }}
              trip={measuring ? distances.trip : trails || review ? undefined : trip}
              stats={
                measuring
                  ? {
                      tint: distances.tint,
                      classes: distances.classes,
                      missed: !!distances.missed,
                      title: 'Walk to ' + aTarget[distances.colour ?? 'washroom'],
                      onPoint(point, room) {
                        const place = !room
                          ? undefined
                          : venueOf(point.storey) === 'main'
                            ? campus.directory.pick(room, point.storey as Floor)
                            : facilityPlace(campus.network, room)
                        distances.stand({ ...point, key: place && keyOf(place) })
                        snap('half')
                      },
                    }
                  : undefined
              }
              activeStep={index}
              spot={spot}
              flat={flat}
              onStep={showStep}
              outdoorFrom={from && !indoors(from) ? from : undefined}
              outdoorTo={to && !indoors(to) ? to : undefined}
              onOutdoor={(stop) => {
                if (!routing) setRouting(true)
                choose(stop, !from)
              }}
              hash={campus.outlineHash}
              named={named}
              tint={studyMap?.tint}
              tintKey={studyMap?.legend}
              buildingNotes={studyMap?.notes}
              marks={measuring ? undefined : placing ? marks : editor ? editorMarks : besideFloor}
              chosenMark={mark?.id}
              onMark={(item) => {
                if (routing) walkToMark(item)
                else showMark(item, false)
              }}
              placeEditor={placing ? { onChoose: () => snap('half') } : undefined}
              chosen={
                mark && onFloor(mark)
                  ? { storey: mark.floor, at: mark.at, id: mark.id, name: mark.name, label: mark.name }
                  : located
                    ? { storey: located.floor, at: located.at, id: located.number, name: located.number, ...together }
                    : standing
                      ? {
                          storey: standing.storey,
                          at: standing.at,
                          id: standing.number ?? '',
                          name: placeName(standing),
                        }
                      : chosenPlace &&
                        chosenSpot && {
                          ...chosenSpot,
                          id: roomOf(chosenPlace),
                          name: chosenPlace.name,
                          ...together,
                        }
              }
              onSeen={setSeen}
              onHit={hit}
              onEnter={openBuilding}
              onLocate={() => {
                if (mark) return placing ? lookAt(mark) : showMark(mark)
                if (located) return locateRoom(located)
                if (review) return inspectEntrance(review.selected)
                if (!chosenPlace) return
                goTo(chosenPlace)
                snap('collapsed')
              }}
            />
          </Suspense>
        )}
        {!interior && !guiding && !drawing && status === 'ready' && (
          <p className="grid h-full place-items-center" role="alert">
            Rebuild the OpenIndoorMaps visitor to enable the city map.
          </p>
        )}
        {!(interior && reviewDrawing) && !guiding && !following && sport !== 'plans' && (
          <div
            style={belowToolbar}
            className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2"
          >
            <div className="pointer-events-auto flex flex-wrap items-stretch gap-2" data-map-chrome>
              {/* The plan is seen from above and has no floors. */}
              {editor !== 'plan' && (
                <ActionMenu
                  label={'Floor · ' + (here ? storeyName(here) : outsideLabel)}
                  align="start"
                  width={224}
                  items={floorItems}
                  triggerClassName={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'h-auto gap-2 pl-1.5 pr-2',
                    mapControl,
                  )}
                  trigger={
                    <>
                      <span
                        aria-hidden="true"
                        data-badge={here ? storeyBadge(here) : undefined}
                        className="grid size-6 place-items-center rounded bg-primary text-xs font-bold text-primary-foreground data-[badge]:before:content-[attr(data-badge)]"
                      >
                        {!here && <MapIcon className="size-3.5" />}
                      </span>
                      <span className="truncate">
                        {here
                          ? storeyName(here)
                          : seen.agora
                            ? 'Agora steps'
                            : seen.outside && !editor
                              ? 'Outside'
                              : 'Campus'}
                      </span>
                      <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                    </>
                  }
                />
              )}
              {!guiding && editor !== 'plan' && (
                <SegmentedControl
                  label="Map view"
                  options={angles}
                  fullWidth={false}
                  value={flat ? 'plan' : '3d'}
                  variant="solid"
                  className={mapOptions}
                  onChange={(value) => setAngle(value === 'plan')}
                />
              )}
              {editor && (
                <Suspense fallback={null}>
                  <EditorLayersMenu
                    step={editor}
                    floor={{ open: floorsOpen, onOpen: openFloors }}
                    className={cn(mapControl, editor === 'plan' && 'min-h-9')}
                  />
                </Suspense>
              )}
              {showFifth && !trip && editor !== 'plan' && (here === '4' || here === '5') && (
                <SegmentedControl
                  label="Visible floors"
                  options={comparisonFloors}
                  value={here === '4' ? '4' : compareFourth ? 'both' : '5'}
                  fullWidth={false}
                  variant="solid"
                  className={cn(mapOptions, 'max-[360px]:ml-auto')}
                  onChange={(value) => {
                    if (value !== '4') setCompareFourth(value === 'both')
                    const floor = value === '4' ? '4' : '5'
                    if (here !== floor) showFloor(floor)
                  }}
                />
              )}
            </div>
          </div>
        )}
        {trip &&
          !trails &&
          !guiding &&
          trip.steps.length > 0 &&
          (index === undefined ? (
            // A phone starts from its sheet.
            !phone && (
              <Button
                size="sm"
                style={belowToolbar}
                className="absolute right-3 top-3 shadow [@media(max-height:500px)]:right-16"
                onClick={() => showStep(0)}
              >
                <Footprints /> Follow steps
              </Button>
            )
          ) : (
            <TripCards
              guide={guideSteps!}
              index={index}
              name={destination}
              arrival={service?.name}
              shown={transfer?.storey && storeys[venueOf(transfer.storey)]}
              previewFloor={previewFloor}
              phone={following}
              show={showStep}
              overview={() => showStep()}
              help={editor ? undefined : setHelp}
              returnTrip={editor ? undefined : returnTrip}
              finish={editor ? clearTrip : leaveDirections}
            />
          ))}
        {help && tripAsk && trip && guideSteps && (index !== undefined || help === 'stop') && (
          <TripHelp
            mode={help}
            slower={slower}
            step={guideSteps[index ?? 0]}
            ask={{ ...tripAsk, stop: remainingStop(trip.stop, index) }}
            via={viaOutside}
            close={() => setHelp(undefined)}
            apply={(next, avoid) => {
              if (avoid && 'door' in avoid) setAvoiding(new Set([...avoiding, avoid.door]))
              if (avoid && 'lift' in avoid) setClosed([...(closed ?? []), { ...avoid, local: true }])
              setFrom(next.from)
              submitRoute(next)
            }}
          />
        )}
        {status !== 'ready' && !guiding && !drawing && (
          <div className="absolute inset-0 grid place-items-center p-4">
            {status === 'unavailable' || status === 'failed' ? (
              <InlineAlert tone="error" title={status === 'failed' ? 'Drawing unavailable' : 'This view needs WebGL'}>
                {status === 'failed' && (
                  <Button size="sm" onClick={() => view.current?.retry()}>
                    Retry
                  </Button>
                )}
                <ExternalLink href={PUBLIC_MAP.replace('/3d', '')}>Open the 2D atlas</ExternalLink>
              </InlineAlert>
            ) : (
              <span
                data-map-chrome
                role="status"
                className="rounded-lg border bg-background px-3 py-2 text-sm shadow-sm"
              >
                Opening UNBC…
              </span>
            )}
          </div>
        )}
      </MapOverlayRoot>
    </div>
  )
  return (
    <>
      {editor ? (
        <Suspense fallback={<ListState loading loadingLabel="Opening the editor…" />}>
          <CampusEditor
            step={editor}
            onStep={openEditor}
            back={
              <Button
                variant="ghost"
                size="icon-field"
                className="shrink-0"
                aria-label="Back to the campus map"
                title="Back to the campus map"
                onClick={() => openEditor()}
              >
                <ArrowLeft />
              </Button>
            }
            map={<MapSlot stage={stage} />}
            sheet={sheet}
            offices={{
              campus,
              opened: opened && 'group' in opened ? opened.group : undefined,
              selected: shownPlace,
              picking: !!takeRoom,
              onPick: (take) => {
                setTakeRoom(() => take)
                snap(take ? 'collapsed' : 'half')
              },
              onOpen: editOffice,
              onShow: showOffice,
              onFind: findRooms,
              onView: (id) => {
                const group = offices.data?.group(id)
                if (group) openOffices({ group })
              },
            }}
            floorOpen={floorsOpen}
            places={{ floor: here === '5' ? undefined : here, onShow: lookAt, onFloor: showFloor }}
            visitor={!inEditor && officeDirectory}
            walk={directionsSection}
            checkWalks={{ getVisitor: () => view.current, leaving, ready: status === 'ready' }}
            onPerson={(slug) => {
              const entry = offices.data?.find({ person: slug })
              if (entry) openOffices(entry)
            }}
            onLook={(storey, at) => look({ at: 'inside', storey, points: [at], zoom: 20.6 })}
            onFloor={(by) => {
              // Highest first. From outdoors, either key shows the floor the menu would.
              const all = storeysOf(seen.venue, campus.floors, showFifth)
              const next = here ? all[all.indexOf(here) - by] : storey
              if (next) showFloor(next)
            }}
            chosen={
              located
                ? { name: located.number, storey: located.floor, at: located.at, clear: () => setSelection(undefined) }
                : chosenPlace &&
                  chosenSpot && {
                    name: chosenPlace.name,
                    storey: chosenSpot.storey,
                    at: chosenSpot.at,
                    clear: () => setSelection(undefined),
                  }
            }
          />
        </Suspense>
      ) : (
        <MapSectionLayout
          sidebar={sidebar}
          table={guiding ? guide.table : undefined}
          desktopSidebarWidth={350}
          disableSidebar={following && !phone}
          suppressMobileSheet={following}
          mobileSnapVisibleHeight={folded && !following ? FOUND : undefined}
          mobilePeek={
            folded && !trails && !guiding ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-left">
                  <div className="truncate text-sm font-semibold">
                    {duration.time} · {Math.round(trip.metres)} m
                  </div>
                  <div className="truncate text-xs text-muted-foreground">To {destination}</div>
                </div>
                <Button
                  size="sm"
                  touchSize="lg"
                  data-map-mobile-sheet-peek-action="true"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    showStep(0)
                  }}
                >
                  <Navigation /> Start
                </Button>
              </div>
            ) : undefined
          }
          mobilePeekTitle={
            interior
              ? facilityName
              : sport
                ? '14 · Northern Sport Centre'
                : review
                  ? 'Entrance review · ' + review.selected.room
                  : guiding
                    ? guide.entry
                      ? entryName(guide.entry)
                      : 'Search the campus guide'
                    : measuring
                      ? (distances.summary ?? 'Walking distances')
                      : browsing
                        ? openedName
                        : studying
                          ? 'Library study rooms'
                          : trails
                            ? outdoor.title
                            : trip
                              ? from?.name + ' → ' + to?.name + ' · ' + trip.metres.toFixed(1) + ' m'
                              : (to?.name ?? mark?.name ?? located?.number ?? 'Find a place')
          }
          mobilePeekSubtitle={
            interior
              ? indoorMap.summary
              : sport
                ? 'Directions to the entrance'
                : review
                  ? 'Entrance · ' + distanceText(review.selected.gap)
                  : guiding
                    ? guide.page === 'site'
                      ? '9 main buildings'
                      : 'Buildings, services and lecture theatres'
                    : measuring
                      ? 'From any room or point on a floor'
                      : browsing
                        ? 'Search or browse'
                        : trails
                          ? outdoor.subtitle
                          : problem
                            ? 'Route unavailable · Open for details'
                            : index !== undefined && trip
                              ? trip.steps[index].message
                              : trip?.overview
                                ? 'Walk · Open for directions'
                                : here
                                  ? storeyName(here) + ' · ' + indoorMap.title
                                  : indoorMap.summary
          }
          mobileSnapTo={sheet.state}
          mobileSnapKey={sheet.id}
        >
          <MapSlot stage={stage} />
        </MapSectionLayout>
      )}
      {/* After its slot, which has to be on the page before the visitor measures itself. */}
      {createPortal(mapArea, stage)}
    </>
  )
}
