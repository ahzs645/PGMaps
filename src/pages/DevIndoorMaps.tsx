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
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Box,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  DoorOpen,
  Focus,
  Footprints,
  Layers,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  Route,
  X,
} from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { failureText, settledSuccess } from '@/lib/state/results'
import { GuideDrawing, GuidePanel, useGuide } from './dev-indoor-maps/CampusGuide'
import { entryName } from './dev-indoor-maps/guide'
import { campusAtom, routeAtom } from './dev-indoor-maps/state/web'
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
import { distanceText } from './dev-indoor-maps/walking'
import { TrailPanel, useTrailPlanner } from './dev-indoor-maps/TrailPlanner'
import { IndoorLegend } from './dev-indoor-maps/IndoorLegend'
import { drawingAppearance, indoorLegend, indoorMap, indoorViews } from './dev-indoor-maps/presentation'
import { useDark } from './dev-indoor-maps/useDark'
import { MapOverlayRoot } from '@/components/ui/map-overlays'
import {
  floorName,
  PUBLIC_MAP,
  visitorLink,
  type Floor,
  type Outline,
  type Place,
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

function PlaceInput({
  campus,
  label,
  placeholder,
  place,
  onChange,
}: {
  campus: CampusMapData
  label: string
  placeholder?: string
  place?: Destination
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

// The three views the phone offers come first, under its names; Trails and Guide are the web's own.
const viewLabel = Object.fromEntries(indoorViews.map((v) => [v.value, v.label])) as Record<
  (typeof indoorViews)[number]['value'],
  string
>
const modes = [
  { label: viewLabel.campus, value: 'map', icon: MapIcon },
  { label: viewLabel['3d'], value: '3d', icon: Box },
  { label: viewLabel.plan, value: 'plan', icon: Layers },
  { label: 'Trails', value: 'trails', icon: Footprints },
  { label: 'Guide', value: 'guide', icon: BookOpen },
] as const

function CampusMap({ campus }: { campus: CampusMapData }) {
  const view = useRef<Visitor | null>(null)
  const dark = useDark()
  const appearance = drawingAppearance(dark)
  // The visitor marks its host `data-layer="interior"` once rooms are drawn rather than the outline.
  const [layer, setLayer] = useState<string>()
  const [floor, setFloor] = useState<Floor>('1')
  const location = useLocation()
  const [, writeParams] = useSearchParams()
  const [saved] = useState(() => readRoute(campus, location.search))
  const awaitingViewer = useRef(!!saved)
  const restoreStep = useRef<number | undefined>(undefined)
  const linked = useRef(!!saved)
  const requestedView = new URLSearchParams(location.search).get('view')
  const openDirections = !saved && requestedView === 'directions'
  const [mode, setMode] = useState<(typeof modes)[number]['value']>(() => {
    const requested = saved ? null : requestedView
    if (import.meta.env.DEV && (requested === 'directory' || requested === 'site' || requested === 'guide'))
      return 'guide'
    if (requested === 'sport' || requested === 'nsc' || requested === 'efl') return 'map'
    return requested === 'trails' || requested === 'plan' || requested === '3d' ? requested : saved ? '3d' : 'map'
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
  const [lift, setLift] = useState(saved?.lift ?? false)
  const [drawing, setDrawing] = useState<Outline>()
  const trails = mode === 'trails'
  const guiding = mode === 'guide'
  const mapped = mode === 'map' || trails || guiding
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
  const plan = mode === 'plan'
  function switchView(next: typeof mode) {
    setInterior(undefined)
    setSport(false)
    setReview(undefined)
    if (next === 'trails' || trails || next === 'guide' || guiding) snap('collapsed')
    setMode(next)
    view.current?.setPlan(next === 'plan')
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
    if (code) setInterior(code)
    else setSport('exterior')
    snap('collapsed')
  }
  function toggleEntrance(room: string) {
    const next = new Set(excludedEntrances)
    if (next.has(room)) next.delete(room)
    else next.add(room)
    setExcludedEntrances(next)
  }
  function inside() {
    if (mapped) switchView('3d')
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
  const outdoor = useTrailPlanner(campus.network, () => snap('collapsed'))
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
      if (indoors(place)) view.current?.focus(place.key)
      else {
        switchView('map')
        if (!routing && !start && isFacility(place)) return openFacility(place.facility, place.id)
        if (!routing && !start && place.id === forestryNode) return openFacility('11')
        if (!routing && !start && place.id === sportRoom) {
          openSport()
          snap('half')
          return
        }
      }
      snap('half')
    }
  }
  function directions(a = from, b = to, preference = profile, via = viaOutside, preferLift = lift) {
    if (!a || !b || !view.current) return
    const outside = !sameFacility(a, b) && (via || !indoors(a) || !indoors(b))
    if (outside) switchView('map')
    else inside()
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
  function routeRoom(id: string, start: boolean) {
    const place = facilityPlace(campus.network, id)
    if (!place) return
    clearTrip()
    setFrom(start ? place : undefined)
    setTo(start ? undefined : place)
    setRouting(true)
    setProfile('walk')
    switchView('map')
    snap('half')
  }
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
  const leaveInterior = () => (interior === '14' ? openSport() : switchView('map'))
  const bookstore = campus.directory.pick('07-240', '1')
  function showStep(i?: number) {
    if (!trip) return
    if (trip.overview && (i === undefined || (!trip.steps[i].floor && !trip.steps[i].facility))) switchView('map')
    else inside()
    trip.show(i)
    setIndex(i)
    snap('collapsed')
  }
  const onPick = useRef<(place: Place) => void>(() => {})
  useEffect(() => {
    onPick.current = (place) => choose(place, routing && !!to && !from)
  })
  const mount = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return
      try {
        const mounted = campus.mount(element, setStatus, (p) => onPick.current(p), setFloor, setDrawing)
        view.current = mounted
        const layers = new MutationObserver(() =>
          setLayer((element.querySelector<HTMLElement>('[data-layer]') ?? element).dataset.layer),
        )
        layers.observe(element, { attributes: true, subtree: true, attributeFilter: ['data-layer'] })
        return () => {
          layers.disconnect()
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
    if (status === 'ready') replay()
  }, [status])
  const present = useEffectEvent(() => {
    if (!trip) return
    const i = restoreStep.current
    restoreStep.current = undefined
    if (i !== undefined && trip.steps[i]) showStep(i)
    else trip.show()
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
  const section = !mapped
    ? (activeStep?.facility ?? (index === undefined && !trip?.overview ? trip?.steps[0]?.facility : undefined))
    : undefined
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
                if (indoors(to)) view.current?.focus(to.key)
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
                  : 'Outdoor grades and barriers are unverified. This profile covers indoor routes only.'}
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
                <div className="flex justify-between">
                  <strong role="status">
                    {trip.metres.toFixed(1)} m · {trip.steps.length} steps
                  </strong>
                  <TextButton onClick={() => showStep()}>Overview</TextButton>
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
                    {trip.warnings.join(' ') || 'Outdoor grades and access are unverified.'}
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
            <Button className="w-full" onClick={() => setRouting(true)}>
              <Route /> Directions
            </Button>
            {!to && (
              <p className="text-sm leading-5 text-muted-foreground">
                Search {(campus.directory.count + destinations.length).toLocaleString('en-CA')} indoor destinations, the
                bus shelter or parking. Select a building number or a walking path on the campus map.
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
      <SidebarSection title="Floor" icon={Layers} className="space-y-3">
        <SegmentedControl
          label="Campus floor"
          value={floor}
          options={[...campus.floors].reverse().map((value) => ({ value, label: value, title: floorName(value) }))}
          onChange={(value) => {
            inside()
            if (!routing) setTo(undefined)
            setIndex(undefined)
            view.current?.setFloor(value)
            snap('collapsed')
          }}
        />
        {campus.hasSteps(floor) && (
          <ToggleRow
            label="Show theatre steps"
            active={steps}
            onClick={() => {
              setSteps(!steps)
              view.current?.setSteps(!steps)
            }}
          />
        )}
      </SidebarSection>
      <SidebarSection title="Campus location" icon={MapPin} className="space-y-2">
        <Button size="sm" variant="outline" onClick={openSport}>
          <Building2 />
          14 · Northern Sport Centre
        </Button>
        <Button size="sm" variant="outline" onClick={() => openFacility('11')}>
          <Building2 /> 11 · Enhanced Forestry Laboratory
        </Button>
        <Button size="sm" variant="outline" onClick={inspectEntrances}>
          <DoorOpen /> Review entrances{excludedEntrances.size ? ' · ' + excludedEntrances.size + ' excluded' : ''}
        </Button>
        {reviewError && (
          <InlineAlert title="Review unavailable" tone="warning">
            {reviewError}
          </InlineAlert>
        )}
        <p className="text-sm">
          3333 University Way
          <br />
          Prince George, BC V2N 4Z9
        </p>
        {mapped ? (
          <p className="text-xs leading-5 text-muted-foreground">
            Select a building number to go inside or a teal path to set a walking stop. Placement is approximate around
            courtyards.
          </p>
        ) : (
          <TextButton
            onClick={() => {
              switchView('map')
              snap('collapsed')
            }}
          >
            Show on campus map
          </TextButton>
        )}
      </SidebarSection>
      <SidebarSection title="Map information" className="space-y-2">
        <p className="text-xs leading-5 text-muted-foreground">
          Orange dashes are estimated connections. Outdoor grades, entrances and door access need confirmation. Follow
          posted restrictions. Check service at amber lift markers.
        </p>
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
          <li>UNBC trail map · OpenIndoorMaps · GeoToolkit</li>
        </ul>
        {!mixed && !viaOutside && (
          <ExternalLink
            href={visitorLink(plan, floor, profile, indoors(to) ? to : undefined, indoors(from) ? from : undefined)}
          >
            Open in OpenIndoorMaps
          </ExternalLink>
        )}
      </SidebarSection>
    </>
  )
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title={trails ? 'UNBC outdoor paths' : indoorMap.title}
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
            Drag to pan. Use right-drag to orbit in 3D. Use the floor connection menu to follow a staircase or elevator.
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
          <Button size="sm" variant="outline" onClick={() => switchView('map')}>
            <MapIcon /> Campus map
          </Button>
        </SidebarSection>
      ) : sport ? (
        <SportPanel
          explore={() => openFacility('14')}
          close={() => switchView('map')}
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
            inside()
            view.current?.focus(review.selected.door.key)
            snap('collapsed')
          }}
          close={() => {
            setReview(undefined)
            snap('half')
          }}
        />
      ) : guiding ? (
        <GuidePanel guide={guide} />
      ) : trails ? (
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
                        : floorName(floor) + ' · ' + indoorMap.title
      }
      mobileSnapTo={sheet.state}
      mobileSnapKey={sheet.id}
    >
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          top: interior || guiding || sport === 'plans' ? belowToolbar.marginTop : 0,
          bottom: 'min(65%, var(--map-mobile-sheet-visible-height, 0px))',
          background: appearance.surface,
        }}
      >
        {/* This area already ends above the phone's sheet, so what is placed in it does not add the
            sheet's height again. */}
        <MapOverlayRoot className="absolute inset-0">
          {/* The drawing and its paper go through the dark filter together (presentation.ts). */}
          <div
            ref={mount}
            className="absolute inset-0"
            inert={mapped || !!section}
            style={{
              visibility: mapped || section ? 'hidden' : undefined,
              background: appearance.paper,
              filter: appearance.filter,
            }}
            data-status={status}
            data-floor={floor}
          />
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
                switchView('3d')
                view.current?.focusBuilding(id)
              }}
              openPlace={(place, route) => {
                switchView('3d')
                if (!route) setFrom(undefined)
                setRouting(route)
                setViaOutside(false)
                choose(place)
                snap(route ? 'half' : 'collapsed')
              }}
            />
          )}
          {interior && (
            <Suspense fallback={<p role="status">Opening drawing…</p>}>
              <InteriorExplorer key={interior} code={interior} back={leaveInterior} room={room} route={routeRoom} />
            </Suspense>
          )}
          {section && (
            <div
              className="absolute inset-x-0 bottom-0"
              style={{ ...belowToolbar, top: index === undefined ? '4rem' : '9.5rem' }}
            >
              <Suspense fallback={<p role="status">Opening floor…</p>}>
                <InteriorExplorer
                  key={index}
                  code={section.level.startsWith('14') ? '14' : '11'}
                  section={section}
                  plan={plan}
                  back={() => showStep()}
                />
              </Suspense>
            </div>
          )}
          {import.meta.env.DEV && sport === 'plans' && <SportPlans back={() => setSport('exterior')} />}
          {mapped && !interior && !guiding && sport !== 'plans' && drawing && (
            <Suspense
              fallback={
                <p role="status" className="grid h-full place-items-center">
                  Opening city map…
                </p>
              }
            >
              <CityMap
                sportFocus={sport === 'exterior'}
                drawing={drawing}
                network={campus.network}
                planner={trails ? outdoor : undefined}
                review={review?.selected}
                overview={trails ? undefined : trip?.overview}
                activeStep={index}
                onStep={showStep}
                outdoorFrom={from && !indoors(from) ? from : undefined}
                outdoorTo={to && !indoors(to) ? to : undefined}
                onOutdoor={(stop) => {
                  if (!routing) setRouting(true)
                  choose(stop, !from)
                }}
                hash={campus.outlineHash}
                place={indoors(to) ? to : undefined}
                onEnter={(id) => {
                  if (id === '14') return openFacility('14')
                  if (id === '11') return openFacility('11')
                  inside()
                  view.current?.focusBuilding(id)
                  snap('collapsed')
                }}
                onLocate={(place) => {
                  inside()
                  view.current?.focus(place.key)
                  snap('collapsed')
                }}
              />
            </Suspense>
          )}
          {mapped && !interior && !guiding && !drawing && status === 'ready' && (
            <p className="grid h-full place-items-center" role="alert">
              Rebuild the OpenIndoorMaps visitor to enable the city map.
            </p>
          )}
          {!interior && (
            <div
              style={guiding || sport === 'plans' ? undefined : belowToolbar}
              className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2"
            >
              <SegmentedControl
                label="Map view"
                options={import.meta.env.DEV ? modes : modes.filter((mode) => mode.value !== 'guide')}
                fullWidth={false}
                value={mode}
                variant="solid"
                className="pointer-events-auto shadow-md max-sm:[&_button]:px-2 max-md:[&_svg]:hidden max-[375px]:[&_button]:px-1"
                onChange={switchView}
              />
              {!mapped && (!trip || index !== undefined) && (
                <div
                  data-map-chrome
                  className="rounded-lg border bg-background px-3 py-2 text-sm font-medium shadow-sm"
                >
                  {section ? levels[section.level] : floorName(floor)}
                </div>
              )}
            </div>
          )}
          {trip &&
            (trip.overview || !mapped) &&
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
          {!mapped && !section && !interior && status === 'ready' && layer === 'interior' && (
            <IndoorLegend
              entries={indoorLegend(plan ? 'plan' : '3d', { dark, route: !!trip }).filter(
                // The visitor marks a current step only while one is followed.
                (entry) => entry.id !== 'route-current' || index !== undefined,
              )}
            />
          )}
          {!mapped && !section && (
            <div
              data-map-chrome
              role="group"
              aria-label="Camera"
              className="absolute right-3 flex rounded-lg border bg-background p-1 shadow-md md:flex-col"
              // Above the legend, which keeps the corner.
              style={{ bottom: 'max(0.75rem, calc(var(--map-legend-panel-visible-height, 0px) + 0.5rem))' }}
            >
              <Button
                size="icon"
                variant="ghost"
                aria-label="Fit campus"
                onClick={() => {
                  view.current?.fit()
                  if (!routing) setTo(undefined)
                  setIndex(undefined)
                }}
              >
                <Focus />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Zoom in" onClick={() => view.current?.zoom(1.75)}>
                <Plus />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Zoom out" onClick={() => view.current?.zoom(1 / 1.75)}>
                <Minus />
              </Button>
              {!plan && (
                <>
                  <Button size="icon" variant="ghost" aria-label="Tilt up" onClick={() => view.current?.tilt(0.2)}>
                    <ChevronUp />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Tilt down" onClick={() => view.current?.tilt(-0.2)}>
                    <ChevronDown />
                  </Button>
                </>
              )}
            </div>
          )}
          {!interior && status !== 'ready' && (!mapped || (!guiding && !drawing)) && (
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
                  {status === 'outline' ? 'Opening UNBC…' : 'Opening ' + floorName(floor) + '…'}
                </span>
              )}
            </div>
          )}
        </MapOverlayRoot>
      </div>
    </MapSectionLayout>
  )
}
