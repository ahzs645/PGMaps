import {
  destinations,
  facilityName as buildingName,
  facilityPlace,
  isFacility,
  levels,
} from './dev-indoor-maps/facilityRoutes'
import { belowToolbar } from './dev-indoor-maps/mobileToolbar'
import { readRoute, routeParams } from './dev-indoor-maps/routeLink'
import { SportPlans, SportPanel } from './dev-indoor-maps/SportReview'
import { sportRoom, sportStop } from './dev-indoor-maps/sportCentre'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Building2,
  Bus,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coffee,
  DoorOpen,
  Footprints,
  Library,
  Link2,
  Map as MapIcon,
  MapPin,
  Presentation,
  Route,
  ShoppingBag,
  Toilet,
  Utensils,
  X,
} from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { cn } from '@/lib/utils'
import { failureText, settledSuccess } from '@/lib/state/results'
import { GuideDrawing, GuidePanel, useGuide } from './dev-indoor-maps/CampusGuide'
import { entryName } from './dev-indoor-maps/guide'
import { campusAtom, groundAtom, groundIdle, routeAtom } from './dev-indoor-maps/state/web'
import { EntrancePanel } from './dev-indoor-maps/EntrancePanel'
import { reviewEntrances, type Entrance } from './dev-indoor-maps/entrances'
import { CITY_URL, fitCampus, original } from './dev-indoor-maps/alignment'
import {
  forestryNode,
  sameFacility,
  forestryStop,
  initialDraft,
  indoors,
  searchCampus,
  type CampusMapData,
  type Destination,
} from './dev-indoor-maps/campusJourney'
import { distanceText, type XY } from './dev-indoor-maps/walking'
import { joinProfiles, walkingMinutes, walkProfile } from './dev-indoor-maps/campusGround'
import { WalkSlope } from './dev-indoor-maps/WalkSlope'
import { TrailPanel, useTrailPlanner } from './dev-indoor-maps/TrailPlanner'
import { indoorMap, indoorViews } from './dev-indoor-maps/presentation'
import type { Aim, Seen } from './dev-indoor-maps/CityMap'
import type { Storeys } from './dev-indoor-maps/FloorLayers'
import type { FloorHit } from './dev-indoor-maps/floorOverlay'
import { storeyBadge, storeyName, storeysOf, venueNames, venueOf, type Storey } from './dev-indoor-maps/mapFloors'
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
const CityMap = lazy(() => import('./dev-indoor-maps/CityMap'))

export default function DevIndoorMaps() {
  return (
    <ToolState>
      <IndoorMaps />
    </ToolState>
  )
}

function IndoorMaps() {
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

/** What people most often look for, each a search that has results in the directory. */
const quickSearches = [
  { label: 'Library', query: 'library', icon: Library },
  { label: 'Food', query: 'dining', icon: Utensils },
  { label: 'Coffee', query: 'coffee', icon: Coffee },
  { label: 'Bookstore', query: 'bookstore', icon: ShoppingBag },
  { label: 'Lecture halls', query: 'lecture', icon: Presentation },
  { label: 'Washrooms', query: 'washroom', icon: Toilet },
  { label: 'Parking', query: 'parking', icon: Car },
  { label: 'Bus', query: 'bus shelter', icon: Bus },
]

function PlaceInput({
  campus,
  label,
  placeholder,
  place,
  quick = false,
  onChange,
}: {
  campus: CampusMapData
  label: string
  placeholder?: string
  place?: Destination
  /** Offer the common searches while nothing is typed. */
  quick?: boolean
  onChange: (place?: Destination) => void
}) {
  const [query, setQuery] = useState('')
  const results = query.trim() && !place ? searchCampus(campus, query.trim()) : []
  function choose(item?: Destination) {
    setQuery('')
    onChange(item)
  }
  if (place)
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-muted p-2">
        <MapPin className="size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-semibold">
            {place.name} ·{' '}
            {indoors(place) ? floorName(place.floor) : isFacility(place) ? levels[place.level] : 'Outdoors'}
          </div>
          <div className="text-xs text-muted-foreground">
            {indoors(place)
              ? place.description
              : isFacility(place)
                ? buildingName(place.facility)
                : 'UNBC walking network'}
          </div>
        </div>
        <Button size="icon-xs" variant="ghost" aria-label={'Clear ' + label} onClick={() => choose()}>
          <X />
        </Button>
      </div>
    )
  return (
    <div>
      <SearchInput
        aria-label={label}
        icon
        placeholder={placeholder ?? label}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results.length === 1) choose(results[0])
          if (e.key === 'Escape') setQuery('')
        }}
      />
      {quick && !query && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common searches">
          {quickSearches.map(({ label, query, icon: Icon }) => (
            <Button key={label} size="xs" variant="outline" onClick={() => setQuery(query)}>
              <Icon /> {label}
            </Button>
          ))}
        </div>
      )}
      {results.map((item) => (
        <ResultRow
          key={indoors(item) ? item.key : item.id}
          title={item.name}
          subtitle={
            indoors(item)
              ? item.description
              : isFacility(item)
                ? buildingName(item.facility)
                : item.id === sportRoom
                  ? 'Proposed entrance · Trail L02'
                  : 'Campus path · ' + item.id
          }
          trailing={indoors(item) ? floorName(item.floor) : isFacility(item) ? levels[item.level] : 'Outdoors'}
          onClick={() => choose(item)}
        />
      ))}
      {query.trim() && !results.length && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          No matches. Try a room number or building name.
        </p>
      )}
    </div>
  )
}

type Mode = 'map' | 'trails' | 'guide'
/** Where a destination is on its floor, for those that are on one. */
function spotOf(place?: Destination): { storey: Storey; at: XY } | undefined {
  if (indoors(place)) return { storey: place.floor, at: place.local }
  const room = isFacility(place) ? destinations.find((d) => d.id === place.id) : undefined
  return room && { storey: room.level, at: room.at }
}
const roomOf = (place: Destination) => (indoors(place) ? place.name : place.id)

// Seen at an angle or from straight above, outdoors and on every floor, under the names the phone uses.
const angles = indoorViews.filter((v) => v.value !== 'campus')

function CampusMap({ campus }: { campus: CampusMapData }) {
  const view = useRef<Visitor | null>(null)
  // Each building keeps its own floor: the Sport Centre's middle level is its entrance.
  const [storeys, setStoreys] = useState<Storeys>({ main: '1', '14': '14-2', '11': '11-1' })
  const [seen, setSeen] = useState<Seen>({ inside: false, venue: 'main' })
  const location = useLocation()
  const [, writeParams] = useSearchParams()
  const [saved] = useState(() => readRoute(campus, location.search))
  const awaitingViewer = useRef(!!saved)
  const restoreStep = useRef<number | undefined>(undefined)
  const linked = useRef(!!saved)
  const requestedView = new URLSearchParams(location.search).get('view')
  const openDirections = !saved && requestedView === 'directions'
  const [mode, setMode] = useState<Mode>(() => {
    const requested = saved ? null : requestedView
    if (import.meta.env.DEV && (requested === 'directory' || requested === 'site' || requested === 'guide'))
      return 'guide'
    if (requested === 'sport' || requested === 'nsc' || requested === 'efl') return 'map'
    return requested === 'trails' ? 'trails' : 'map'
  })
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
    switch (requestedView) {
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
      default:
        return { at: 'campus' }
    }
  })
  const [lift, setLift] = useState(saved?.lift ?? false)
  const [drawing, setDrawing] = useState<Outline>()
  const trails = mode === 'trails'
  const guiding = mode === 'guide'
  const [status, setStatus] = useState<Status>('outline')
  const [steps, setSteps] = useState(false)
  const [profile, setProfile] = useState<Profile>(saved?.profile ?? 'walk')
  const [routing, setRouting] = useState(!!saved || openDirections)
  const [from, setFrom] = useState<Destination | undefined>(saved?.from)
  const [to, setTo] = useState<Destination | undefined>(saved?.to)
  const [index, setIndex] = useState<number>()
  const [sheet, setSheet] = useState<{ state: 'collapsed' | 'half'; id: number }>({
    state: openDirections ? 'half' : 'collapsed',
    id: 0,
  })
  const [viaOutside, setViaOutside] = useState(saved?.via ?? false)
  const [excludedEntrances, setExcludedEntrances] = useState<ReadonlySet<string>>(saved?.excluded ?? new Set())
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
  const trip = settledSuccess(result)
  const problem = failureText(result, 'Could not calculate this route.')
  // A floor and the campus share one angle. Routes and paths outdoors are read from above unless asked.
  const [flatModel, setFlatModel] = useState(requestedView === 'plan')
  const [flatPaths, setFlatPaths] = useState(true)
  const onPaths = trails || !!review || !!trip?.overview
  const flat = onPaths ? flatPaths : flatModel
  function setAngle(above: boolean) {
    if (onPaths) setFlatPaths(above)
    else setFlatModel(above)
  }
  function switchView(next: Mode) {
    setInterior(undefined)
    setSport(false)
    setReview(undefined)
    if (next === 'trails' || trails || next === 'guide' || guiding) snap('collapsed')
    setMode(next)
  }
  /** Shows a floor on the map, coming closer when the map is too far out to see inside. */
  function look(next: Extract<Aim, { storey: Storey }>) {
    setStoreys((all) => ({ ...all, [venueOf(next.storey)]: next.storey }))
    setAim(next)
  }
  function goTo(place: Destination) {
    const at = spotOf(place)
    if (at) look({ at: 'inside', storey: at.storey, points: [at.at], zoom: 19.4 })
  }
  const openSport = () => openFacility()
  function openFacility(code?: '14' | '11', number?: string) {
    clearTrip()
    setRouting(false)
    setFrom(undefined)
    setTo(undefined)
    setViaOutside(false)
    switchView('map')
    setRoom(number)
    if (code) {
      setInterior(code)
      const place = number ? facilityPlace(campus.network, number) : undefined
      if (place) goTo(place)
      else look({ at: 'floor', storey: storeys[code] })
    } else {
      setSport('exterior')
      setAim({ at: 'sport' })
    }
    snap('collapsed')
  }
  function toggleEntrance(room: string) {
    const next = new Set(excludedEntrances)
    if (next.has(room)) next.delete(room)
    else next.add(room)
    setExcludedEntrances(next)
  }
  function snap(state: 'collapsed' | 'half') {
    setSheet((previous) => ({ state, id: previous.id + 1 }))
  }
  const params = new URLSearchParams(location.search)
  const guide = useGuide(
    campus,
    guiding,
    params.get('view') === 'site' || params.get('sheet') === 'site' ? 'site' : 'directory',
    () => snap('collapsed'),
  )
  // Heights are read once a walk is on screen: the campus map itself needs none of them.
  const ground = useRead(trails || trip?.overview ? groundAtom : groundIdle).data
  const outdoor = useTrailPlanner(campus.network, () => snap('collapsed'), ground)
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
    run(Atom.Reset)
    view.current?.clearRoute()
    setIndex(undefined)
  }
  function choose(place?: Destination, start = false) {
    clearTrip()
    if (start) setFrom(place)
    else setTo(place)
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
    }
  }
  function directions(a = from, b = to, preference = profile, via = viaOutside, preferLift = lift) {
    if (!a || !b || !view.current) return
    const outside = !sameFacility(a, b) && (via || !indoors(a) || !indoors(b))
    switchView('map')
    clearTrip()
    run({
      view: view.current,
      campus,
      from: a,
      to: b,
      profile: preference,
      outside,
      excludedEntrances,
      lift: preferLift,
    })
    snap(outside && preference === 'walk' ? 'collapsed' : 'half')
  }
  function startExample(a: Destination, b: Destination, via = false) {
    setFrom(a)
    setTo(b)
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
    setTo(facilityStop)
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
    if (id === '14' || id === '11') return openFacility(id)
    const label = drawing?.labels.find((l) => l[0] === id)
    if (!label) return
    // A building that does not reach the floor on show opens on its own first one.
    const floors = campus.manifest.buildings?.find((b) => b.id === id)
    const shown = storeys.main as Floor
    const floor = floors && !floors.floors.includes(shown) ? floors.initial : shown
    switchView('map')
    look({ at: 'inside', storey: floor, points: [[label[1] / 1000, label[3] / 1000]] })
    snap('collapsed')
  }
  const bookstore = campus.directory.pick('07-240', '1')
  function showStep(i?: number) {
    if (!trip) return
    switchView('map')
    setIndex(i)
    frameTrip(trip, i)
    snap('collapsed')
  }
  /** Turns to the floor a step is on; the outdoor part of a trip frames itself. */
  function frameTrip(shown: NonNullable<typeof trip>, i?: number) {
    const { steps: lines, stretches } = shown.floors
    const line = i === undefined ? undefined : lines[i]
    const first = line ?? (i === undefined ? stretches[0] : undefined)
    if (first) setStoreys((all) => ({ ...all, [venueOf(first.storey)]: first.storey }))
    if (shown.overview) return
    const points = line
      ? line.points
      : stretches.filter((s) => venueOf(s.storey) === venueOf(first!.storey)).flatMap((s) => s.points)
    if (first && points.length)
      setAim({ at: 'inside', storey: first.storey, points: points.map(([x, z]) => [x, z]), zoom: 19.4 })
  }
  const pick = (place: Destination) => choose(place, routing && !!to && !from)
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
    if (i !== undefined && trip.steps[i]) showStep(i)
    else frameTrip(trip)
  })
  useEffect(() => {
    if (trip) present()
  }, [trip])
  const syncLink = useEffectEvent(() => {
    if (awaitingViewer.current || result.waiting || (!linked.current && !trip)) return
    const query = routeParams(
      window.location.search,
      trip && from && to
        ? { from, to, profile, lift: sportRoute && lift, via: viaOutside, excluded: excludedEntrances, index }
        : undefined,
    )
    linked.current = !!trip
    if (query.toString() !== window.location.search.slice(1))
      writeParams(query, { replace: true, preventScrollReset: true })
  })
  useEffect(() => {
    syncLink()
  }, [trip, index, result.waiting])
  const activeRow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (index !== undefined) activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const activeStep = index === undefined ? undefined : trip?.steps[index]
  const tripFloors = visited(trip?.floors)
  const storey = storeys[seen.venue]
  const here = seen.inside ? storey : undefined
  function goOutside() {
    switchView('map')
    setIndex(undefined)
    setAim({ at: 'campus' })
    snap('collapsed')
  }
  function showFloor(value: Storey) {
    if (mode !== 'map' || review || sport) switchView('map')
    if (!trip && !routing && indoors(to) && to.floor !== value) setTo(undefined)
    look({ at: 'floor', storey: value })
    snap('collapsed')
  }
  function hit(target: FloorHit) {
    if ('go' in target) return showFloor(target.go)
    if (venueOf(target.storey) !== 'main') {
      const place = facilityPlace(campus.network, target.room)
      if (!place) return
      if (routing) pick(place)
      else openFacility(place.facility, place.id)
      return
    }
    const place = campus.directory.pick(target.room, target.storey as Floor)
    if (place && !trip) pick(place)
  }
  const floorItems: ActionMenuItem[] = [
    { type: 'label', id: 'venue', label: venueNames[seen.venue] },
    ...storeysOf(seen.venue, campus.floors).map(
      (value): ActionMenuItem => ({
        id: value,
        label: storeyName(value),
        description: tripFloors.has(value) ? 'On this route' : undefined,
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
      checked: !here,
      onSelect: goOutside,
    },
  ]
  const chosenPlace = trip ? undefined : interior && room ? facilityPlace(campus.network, room) : (to ?? from)
  const chosenSpot = spotOf(chosenPlace)
  const directionsPanel = (
    <>
      <SidebarSection
        title={routing ? 'Directions' : 'Find a place'}
        icon={routing ? Route : MapPin}
        className="space-y-3"
        actions={
          routing && (
            <TextButton
              onClick={() => {
                clearTrip()
                setFrom(undefined)
                setRouting(false)
                setViaOutside(false)
              }}
            >
              {trip ? 'End' : 'Close'}
            </TextButton>
          )
        }
      >
        {routing && (
          <PlaceInput
            key="from"
            label="Starting point"
            campus={campus}
            place={from}
            onChange={(p) => choose(p, true)}
          />
        )}
        <PlaceInput
          key={routing ? 'to' : 'find'}
          label={routing ? 'Destination' : 'Find a place'}
          placeholder={routing ? undefined : 'Room, name or path'}
          campus={campus}
          place={to}
          quick={!routing}
          onChange={(p) => choose(p)}
        />
        {routing ? (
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
            {to && !indoors(to) && to.id === forestryNode && (
              <InlineAlert title="Enhanced Forestry Laboratory" tone="warning">
                Directions end on the L16 path. Arrange access with the lab before visiting.
              </InlineAlert>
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
                  : 'Stairs, curbs and other barriers outdoors are unverified. This profile covers indoor routes only.'}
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
                  setFrom(to)
                  setTo(from)
                }}
              >
                <ArrowUpDown />
              </Button>
            </div>
            {problem && (
              <InlineAlert tone="error" title="Route unavailable">
                {problem}
              </InlineAlert>
            )}
            {trip && (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div role="status">
                    <div className="text-xl font-semibold">{walkingMinutes(trip.metres)} min walk</div>
                    <div className="text-sm tabular-nums text-muted-foreground">
                      {trip.metres.toFixed(1)} m · {trip.steps.length} steps
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button size="xs" variant="outline" onClick={() => showStep()}>
                      Overview
                    </Button>
                    <CopyButton
                      className={buttonVariants({ size: 'xs', variant: 'outline' })}
                      text={() => window.location.href}
                    >
                      <Link2 /> Copy link
                    </CopyButton>
                  </div>
                </div>
                {to && !indoors(to) && (to.id === forestryNode || to.id === sportRoom || isFacility(to)) && (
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
                      outside · {distanceText(trip.overview.gapMetres)} estimated links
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
                {(trip.overview || trip.warnings.length > 0) && (
                  <InlineAlert tone="warning" title={trip.overview ? 'Provisional walk' : 'Access'}>
                    {trip.warnings.join(' ') || 'Doors, stairs and access are unverified.'}
                  </InlineAlert>
                )}
                {trip.steps.map((s, i) => (
                  <div key={i} ref={i === index ? activeRow : undefined}>
                    <ResultRow
                      leading={s.crossing && <DoorOpen className="size-4" aria-hidden="true" />}
                      accent={s.crossing ? 'orange' : 'theme'}
                      title={s.crossing ? s.crossing.direction + ' ' + s.crossing.building : s.message}
                      subtitle={
                        s.crossing
                          ? s.crossing.room + ' · Floor ' + s.crossing.floor + ' · Provisional'
                          : s.facility
                            ? levels[s.facility.level] + ' · Estimated'
                            : s.floor
                              ? floorName(s.floor)
                              : 'Outdoors'
                      }
                      selected={i === index}
                      onClick={() => showStep(i)}
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => setRouting(true)}>
                <Route /> Directions
              </Button>
              {to && (
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setFrom(to)
                    setTo(undefined)
                    setRouting(true)
                  }}
                >
                  <MapPin /> Start here
                </Button>
              )}
            </div>
            {!to && (
              <p className="text-xs leading-5 text-muted-foreground">
                {(campus.directory.count + destinations.length).toLocaleString('en-CA')} rooms and places indoors. You
                can also select a building number or a path on the campus map.
              </p>
            )}
          </>
        )}
        {!trip && !result.waiting && !from && !to && (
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
      {here && seen.venue === 'main' && campus.hasSteps(here as Floor) && (
        <SidebarSection>
          <ToggleRow label="Show theatre steps" active={steps} onClick={() => setSteps(!steps)} />
        </SidebarSection>
      )}
      <SidebarSection title="Explore" icon={MapIcon} className="flex flex-col items-start gap-2">
        <Button size="sm" variant="outline" onClick={() => switchView('trails')}>
          <Footprints /> Paths and slopes
        </Button>
        <Button size="sm" variant="outline" onClick={openSport}>
          <Building2 />
          14 · Northern Sport Centre
        </Button>
        <Button size="sm" variant="outline" onClick={() => openFacility('11')}>
          <Building2 /> 11 · Enhanced Forestry Laboratory
        </Button>
        {import.meta.env.DEV && (
          <Button size="sm" variant="outline" onClick={() => switchView('guide')}>
            <BookOpen /> Campus guide
          </Button>
        )}
      </SidebarSection>
      <SidebarSection>
        <DisclosureRow
          title="About this map"
          summary={excludedEntrances.size ? excludedEntrances.size + ' entrances excluded' : undefined}
          defaultOpen={excludedEntrances.size > 0}
          className="text-sm"
          contentClassName="space-y-3"
        >
          <p className="text-xs leading-5 text-muted-foreground">
            Orange dashes are estimated connections. Entrances and door access need confirmation. Buildings and ground
            come from LiDAR flown in July 2024. Path slopes do not show stairs or curbs. Follow posted restrictions and
            check service at amber lift markers.
          </p>
          <Button size="sm" variant="outline" onClick={inspectEntrances}>
            <DoorOpen /> Review entrances{excludedEntrances.size ? ' · ' + excludedEntrances.size + ' excluded' : ''}
          </Button>
          {reviewError && (
            <InlineAlert title="Review unavailable" tone="warning">
              {reviewError}
            </InlineAlert>
          )}
          <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
            <li>
              <ExternalLink href={CITY_URL}>
                Building outlines under the Open Government Licence – City of Prince George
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
          {!mixed && !viaOutside && (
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
  const backToCampus = (
    <SidebarSection>
      <Button size="xs" variant="outline" onClick={goOutside}>
        <ArrowLeft /> Back to campus
      </Button>
    </SidebarSection>
  )
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title={trails ? 'Paths and slopes' : indoorMap.title}
      subtitle={indoorMap.place}
      icon={trails ? Footprints : Building2}
      hideTitleOnMobile
      back={
        <Button variant="ghost" size="icon-xs" asChild>
          <Link to="/dev" aria-label="Back to development pages">
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      {interior ? (
        <SidebarSection title={facilityName} icon={Building2} className="space-y-3">
          <p className="text-sm">
            {interior === '14'
              ? 'Choose a level and destination for directions. The lobby elevator serves all three levels.'
              : 'Choose a destination on Level 1 or Level 2. Office routes end in the corridor. No elevator has been confirmed.'}
          </p>
          <InlineAlert
            title={interior === '14' ? 'Check in at reception' : 'Arrange access before visiting'}
            tone="warning"
          >
            {interior === '14'
              ? 'The west entrance and floor connections are estimates. Some areas require an authorized fob.'
              : 'The L16 approach and stairs are estimates. Enter only with permission.'}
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
            Choose a level from the floor menu on the map. Select a destination's name for directions.
          </p>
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
          inside={() => {
            switchView('map')
            setTo(review.selected.door)
            goTo(review.selected.door)
            snap('collapsed')
          }}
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
      ) : trails ? (
        <>
          {backToCampus}
          <TrailPanel
            plan={outdoor}
            onDirections={() => {
              clearTrip()
              setFrom(outdoor.from)
              setTo(outdoor.to)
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
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={guiding ? guide.table : undefined}
      desktopSidebarWidth={350}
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
                : trails
                  ? outdoor.title
                  : trip
                    ? from?.name + ' → ' + to?.name + ' · ' + trip.metres.toFixed(1) + ' m'
                    : (to?.name ?? 'Find a place')
      }
      mobilePeekSubtitle={
        interior
          ? indoorMap.summary
          : sport
            ? 'Directions to the proposed entrance'
            : review
              ? 'Unverified gap · ' + distanceText(review.selected.gap)
              : guiding
                ? guide.page === 'site'
                  ? '9 main buildings'
                  : 'Buildings, services and lecture theatres'
                : trails
                  ? outdoor.subtitle
                  : problem
                    ? 'Route unavailable · Open for details'
                    : index !== undefined && trip
                      ? trip.steps[index].message
                      : trip?.overview
                        ? 'Provisional walk · Open for directions'
                        : here
                          ? storeyName(here) + ' · ' + indoorMap.title
                          : indoorMap.summary
      }
      mobileSnapTo={sheet.state}
      mobileSnapKey={sheet.id}
    >
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          top: (interior && reviewDrawing) || guiding || sport === 'plans' ? belowToolbar.marginTop : 0,
          bottom: 'min(65%, var(--map-mobile-sheet-visible-height, 0px))',
        }}
      >
        {/* This area already ends above the phone's sheet, so what is placed in it does not add the
            sheet's height again. */}
        <MapOverlayRoot className="absolute inset-0">
          {/* The visitor answers directions and gives the campus outline; the map draws its floors. */}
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
                setTo(undefined)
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
                steps={steps}
                drawing={drawing}
                network={campus.network}
                planner={trails ? outdoor : undefined}
                review={review?.selected}
                trip={trails || review ? undefined : trip}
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
                chosen={chosenPlace && chosenSpot && { ...chosenSpot, id: roomOf(chosenPlace), name: chosenPlace.name }}
                onSeen={setSeen}
                onHit={hit}
                onEnter={openBuilding}
                onLocate={() => {
                  const place = review?.selected.door ?? chosenPlace
                  if (!place) return
                  if (review) {
                    switchView('map')
                    setTo(review.selected.door)
                  }
                  goTo(place)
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
          {!(interior && reviewDrawing) && !guiding && sport !== 'plans' && (
            <div
              style={belowToolbar}
              className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2"
            >
              <div className="pointer-events-auto flex items-stretch gap-2">
                <ActionMenu
                  label={'Floor · ' + (here ? storeyName(here) : 'Campus outdoors')}
                  align="start"
                  width={224}
                  items={floorItems}
                  triggerClassName={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'h-auto gap-2 bg-background pl-1.5 pr-2 shadow-md',
                  )}
                  trigger={
                    <>
                      <span className="grid size-6 place-items-center rounded bg-primary text-xs font-bold text-primary-foreground">
                        {here ? storeyBadge(here) : <MapIcon className="size-3.5" aria-hidden="true" />}
                      </span>
                      <span className="truncate">{here ? storeyName(here) : 'Campus'}</span>
                      <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                    </>
                  }
                />
                {!guiding && (
                  <SegmentedControl
                    label="Map view"
                    options={angles}
                    fullWidth={false}
                    value={flat ? 'plan' : '3d'}
                    variant="solid"
                    className="shadow-md"
                    onChange={(value) => setAngle(value === 'plan')}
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
              <Button
                size="sm"
                style={belowToolbar}
                className="absolute right-3 top-3 shadow max-sm:px-2"
                aria-label="Follow steps"
                onClick={() => showStep(0)}
              >
                <Footprints />
                <span className="hidden sm:inline">Follow steps</span>
                <span className="sm:hidden">Steps</span>
              </Button>
            ) : (
              <div
                data-map-chrome
                style={belowToolbar}
                className="absolute left-3 top-16 flex w-[calc(100%-1.5rem)] max-w-md items-center gap-1 rounded-xl border bg-background p-1.5 shadow-lg"
                role="group"
                aria-label="Journey steps"
              >
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Previous step"
                  disabled={index === 0}
                  onClick={() => showStep(index - 1)}
                >
                  <ChevronLeft />
                </Button>
                <div role="status" className="min-w-0 flex-1 text-xs leading-4">
                  <div className="text-muted-foreground">
                    {activeStep?.crossing && <DoorOpen aria-hidden="true" className="mr-1 inline size-3.5" />}
                    {index + 1} / {trip.steps.length} ·{' '}
                    {activeStep?.crossing
                      ? 'Entrance connection'
                      : activeStep?.facility
                        ? levels[activeStep.facility.level] + ' · Estimated'
                        : activeStep?.floor
                          ? floorName(activeStep.floor)
                          : 'Outdoors'}
                    {trip.overview &&
                      !activeStep?.crossing &&
                      !activeStep?.floor &&
                      !activeStep?.facility &&
                      ' · Provisional'}
                  </div>
                  <strong>{trip.steps[index].message}</strong>
                  <progress
                    className="mt-1 block h-1 w-full accent-primary"
                    aria-label="Route progress"
                    value={index + 1}
                    max={trip.steps.length}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Next step"
                  disabled={index === trip.steps.length - 1}
                  onClick={() => showStep(index + 1)}
                >
                  <ChevronRight />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Route overview" onClick={() => showStep()}>
                  <X />
                </Button>
              </div>
            ))}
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
    </MapSectionLayout>
  )
}
