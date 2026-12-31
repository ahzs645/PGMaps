import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { TimelineBucket } from '@pgmaps/geo-toolkit/calculations'
import { MapCursorReadout, type MapCursorPlace } from '@pgmaps/geo-toolkit/map/map-cursor-readout'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { useMediaQuery } from '@pgmaps/geo-toolkit/workspace/useMediaQuery'
import type { RoadNetwork } from '@pgmaps/geo-toolkit/calculations'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Map, MapControls } from '@/components/ui/map'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { answerTrip } from '@/lib/tripPlanner/questions'
import { RATING_LABELS, vehicleById } from '@/lib/tripPlanner/roads'
import { arrivalDates, insertStop, removeStop, setNights, type Trip } from '@/lib/tripPlanner/trip'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { tripBasemap } from './dev-trip-planner/basemaps'
import { toggleLayer, TRIP_LAYERS } from './dev-trip-planner/catalogue'
import type { CatalogueItem } from './dev-trip-planner/LayerInfo'
import { LayersPanel } from './dev-trip-planner/LayersPanel'
import { loadRoads } from './dev-trip-planner/loaders'
import { LegendPills, MapChrome } from './dev-trip-planner/MapChrome'
import { loadPlaces, placeKind, PLACE_KINDS, placesWithin, TILE_PLACES_ZOOM } from './dev-trip-planner/places'
import { readLayer } from './dev-trip-planner/readout'
import { freshTrip, readSavedTrip, readTripView, writeSavedTrip, writeTripView } from './dev-trip-planner/savedTrip'
import { TripCamera, TripPins, TripRoutes } from './dev-trip-planner/TripRoutes'
import { CatalogueLayer, LabelsOnTop, useLayerHours } from './dev-trip-planner/TripMapLayers'
import { PlaceCard, PlacesLayer, ViewBounds, type PickedPlace } from './dev-trip-planner/TripPlaces'
import { TripSearch } from './dev-trip-planner/TripSearch'
import { TripSidebar } from './dev-trip-planner/TripSidebar'
import { useTripPlan, type PlannedLeg } from './dev-trip-planner/useTripPlan'

const LEGS_TABLE = [
  textColumn<PlannedLeg>('from', 'From', (leg) => leg.from.name, { width: 190 }),
  textColumn<PlannedLeg>('to', 'To', (leg) => leg.to.name, { width: 190 }),
  textColumn<PlannedLeg>('via', 'By way of', (leg) => leg.route?.via.join(', ')),
  numberColumn<PlannedLeg>('km', 'Distance (km)', (leg) => leg.route && leg.route.metres / 1000),
  numberColumn<PlannedLeg>('hours', 'Driving (h)', (leg) => leg.route && leg.route.seconds / 3600),
  numberColumn<PlannedLeg>('climb', 'Climb (m)', (leg) => leg.route && Math.round(leg.route.climbMetres)),
  numberColumn<PlannedLeg>('steepest', 'Steepest km (%)', (leg) => leg.route && leg.route.steepest * 100),
  textColumn<PlannedLeg>('rating', 'Rating', (leg) => leg.route && RATING_LABELS[leg.route.rating]),
  textColumn<PlannedLeg>('ferry', 'Ferry', (leg) => (leg.route?.ferry ? 'Yes' : leg.route && 'No')),
]

type Box = [number, number, number, number]
const boxOf = (points: readonly (readonly number[])[]): Box =>
  points.reduce<Box>(
    ([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
const legBox = (leg: PlannedLeg) =>
  boxOf([
    [leg.from.longitude, leg.from.latitude],
    [leg.to.longitude, leg.to.latitude],
    ...(leg.solved?.routes.flatMap((route) => route.coordinates) ?? []),
  ])

const hourLabel = new Intl.DateTimeFormat('en-CA', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const dayLabel = new Intl.DateTimeFormat('en-CA', { weekday: 'short' })
function hourBuckets(times: readonly string[]): TimelineBucket[] {
  let day = ''
  return times.map((time, i) => {
    const start = new Date(time)
    const name = dayLabel.format(start)
    const first = name !== day
    day = name
    return {
      key: time,
      label: hourLabel.format(start),
      tickLabel: first ? name : start.toLocaleTimeString('en-CA', { hour: 'numeric' }),
      periodStart: first,
      start,
      end: new Date(times[i + 1] ?? time),
    }
  })
}

export default function DevTripPlanner() {
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)')
  const wide = useMediaQuery('(min-width: 768px)')
  const [, setParams] = useSearchParams()
  const [first] = useState(() => readTripView(window.location.search))

  const [network, setNetwork] = useState<RoadNetwork | null>(null)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState(readSavedTrip)
  const { trip, pins } = saved
  const vehicle = vehicleById(saved.vehicle)
  const setTrip = (change: (trip: Trip) => Trip) => setSaved((now) => ({ ...now, trip: change(now.trip) }))
  useEffect(() => writeSavedTrip(saved), [saved])

  const load = useCallback(() => {
    setFailed(false)
    loadRoads().then(setNetwork, () => setFailed(true))
  }, [])
  useEffect(() => {
    const title = document.title
    document.title = 'Trip planner · PG Maps'
    load()
    return () => {
      document.title = title
    }
  }, [load])

  const plan = useTripPlan(network, trip, vehicle, { calm })
  const { legs, active, solving } = plan

  const [layersOn, setLayersOn] = useState(first.layers)
  const [placesOn, setPlacesOn] = useState(first.places)
  const [basemap, setBasemap] = useState(first.basemap)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [searching, setSearching] = useState(first.open === 'search')
  const [panel, setPanel] = useState(first.open === 'layers')
  const [showSidebar, setShowSidebar] = useState(true)
  const [focused, setFocused] = useState<string | null>(null)
  const [openStop, setOpenStop] = useState<string | null>(null)
  const [picked, setPicked] = useState<PickedPlace | null>(null)
  const [following, setFollowing] = useState(true)
  const [showing, setShowing] = useState(0)
  // A phone's open sheet leaves room for the map alone.
  const [sheetUp, setSheetUp] = useState(false)

  useEffect(() => {
    const next = writeTripView(window.location.search, { layers: layersOn, places: placesOn, basemap, panel })
    if (next !== window.location.search.replace(/^\?/, '')) setParams(next, { replace: true })
  }, [layersOn, placesOn, basemap, panel, setParams])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
        setSearching(true)
      }
    }
    // Ahead of the site's own search, which this page's stands in for.
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  const shown = useMemo(() => TRIP_LAYERS.filter(({ id }) => layersOn.includes(id)), [layersOn])
  const timed = shown.find(({ draw }) => draw.kind === 'timed')
  const [hour, setHour] = useState<string | null>(null)
  const hours = useLayerHours(timed, hour)
  const buckets = useMemo(() => hourBuckets(hours.times), [hours.times])
  // Radar looks back and a forecast ahead: with no hour picked, each opens on the one nearest now.
  const hourIndex = hours.time ? hours.times.indexOf(hours.time) : 0

  const isOn = (item: CatalogueItem) =>
    item.type === 'layer' ? layersOn.includes(item.layer.id) : placesOn.includes(item.kind.id)
  const toggle = (item: CatalogueItem) => {
    if (item.type === 'layer') setLayersOn((on) => toggleLayer(on, item.layer.id))
    else {
      setPlacesOn((on) => (on.includes(item.kind.id) ? on.filter((id) => id !== item.kind.id) : [...on, item.kind.id]))
      setPicked(null)
    }
  }

  // Counts of the places in view, once their lists are open or they are on the map.
  const [view, setView] = useState<{ bounds: Box; zoom: number } | null>(null)
  const onView = useCallback((bounds: Box, zoom: number) => setView({ bounds, zoom }), [])
  const [read, setRead] = useState<Readonly<Record<string, Awaited<ReturnType<typeof loadPlaces>> | 'failed'>>>({})
  const counting = panel || searching
  useEffect(() => {
    if (!counting) return
    let live = true
    for (const kind of PLACE_KINDS)
      if (kind.read)
        loadPlaces(kind).then(
          (places) => live && setRead((now) => (now[kind.id] === places ? now : { ...now, [kind.id]: places })),
          () => live && setRead((now) => ({ ...now, [kind.id]: 'failed' })),
        )
    return () => {
      live = false
    }
  }, [counting])
  const counts = useMemo(() => {
    const said = new globalThis.Map<string, string>()
    for (const { id, tileClasses } of PLACE_KINDS) {
      const all = id === 'pinned' ? pins : read[id]
      const number = all && all !== 'failed' && view ? placesWithin(all, view.bounds).length : null
      said.set(
        id,
        tileClasses
          ? (view?.zoom ?? 0) < TILE_PLACES_ZOOM
            ? 'zoom in'
            : 'in view'
          : all === 'failed'
            ? 'not read'
            : number === null
              ? '…'
              : number > 200
                ? '200+'
                : String(number),
      )
    }
    return said
  }, [read, pins, view])

  const top = shown[shown.length - 1]
  const speaking = shown.filter(({ draw }) => draw.kind !== 'tiles' || draw.say)
  const readoutKey = speaking.map(({ id }) => `${id}:${choices[id] ?? ''}`).join('|')
  const readAt = useCallback(
    async (place: MapCursorPlace, signal: AbortSignal) => {
      const answers = await Promise.all(
        speaking.map((layer) =>
          readLayer(layer, { hours, choice: choices[layer.id] ?? layer.choice?.initial ?? '' }, place, signal).catch(
            () => null,
          ),
        ),
      )
      return answers.filter(Boolean).join(' · ') || null
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `readoutKey` names the layers and their choices
    [readoutKey, hours],
  )

  const follow = (change?: () => void) => {
    setFollowing(true)
    setShowing((n) => n + 1)
    change?.()
  }
  const focusLeg = (key: string | null) => follow(() => setFocused(key))
  const current =
    active?.solved.key ?? (solving ? legs.find(({ phase }) => phase !== 'done')?.key : undefined) ?? focused
  const target = useMemo(() => {
    const leg = legs.find(({ key }) => key === current)
    // A leg is framed by its ends before its routes are known, and stays framed as they come.
    if (leg) return { key: `${leg.key}/${showing}`, bounds: legBox(leg) }
    const box = boxOf([
      ...trip.stops.map((stop) => [stop.longitude, stop.latitude]),
      ...legs.flatMap(({ route }) => route?.coordinates ?? []),
    ])
    return { key: `whole/${showing}`, bounds: box }
  }, [legs, current, trip.stops, showing])
  const lit = useMemo(() => {
    const leg = legs.find(({ key }) => key === current)
    return leg ? [leg.from.id, leg.to.id] : []
  }, [legs, current])

  const styles = useMemo(
    () => ({ light: tripBasemap(basemap, 'light'), dark: tripBasemap(basemap, 'dark') }),
    [basemap],
  )
  const [start] = useState(() => {
    const [w, s, e, n] = boxOf(trip.stops.map((stop) => [stop.longitude, stop.latitude]))
    return { center: [(w + e) / 2, (s + n) / 2] as [number, number], zoom: wide ? 5.4 : 4.6 }
  })

  const sources = useMemo(
    () => [
      defineTableSource<PlannedLeg>({
        id: 'trip-legs',
        label: 'Legs of the trip',
        rows: legs,
        columns: LEGS_TABLE,
        getRowId: (leg) => leg.key,
        getRowCenter: (leg) => [leg.to.longitude, leg.to.latitude],
      }),
    ],
    [legs],
  )
  const table = useMapTable({
    sources,
    flyOnSelect: false,
    selectedRowId: focused,
    onSelectRow: (leg: PlannedLeg) => focusLeg(leg.key),
  })

  const isPinned = (place: { id: string }) => pins.some(({ id }) => id === place.id)
  const togglePin = ({ kind: _kind, ...place }: PickedPlace) =>
    setSaved((now) => ({
      ...now,
      pins: now.pins.some(({ id }) => id === place.id)
        ? now.pins.filter(({ id }) => id !== place.id)
        : [...now.pins, place],
    }))
  const addStop = (place: PickedPlace) => {
    setTrip((now) =>
      insertStop(now, {
        id: `${place.kind.id}-${place.id}-${now.stops.length}`,
        name: place.name,
        detail: place.kind.label,
        longitude: place.longitude,
        latitude: place.latitude,
        nights: place.kind.id === 'camping' || place.kind.id === 'stays' ? 1 : 0,
      }),
    )
    setPicked(null)
    follow(() => setFocused(null))
  }

  const sidebar = (
    <TripSidebar
      trip={trip}
      vehicle={vehicle}
      onVehicle={(id) => {
        setFocused(null)
        setSaved((now) => ({ ...now, vehicle: id }))
      }}
      onDate={(startDate) => setTrip((now) => ({ ...now, startDate }))}
      onToday={() => {
        const now = new Date()
        const pad = (n: number) => String(n).padStart(2, '0')
        setTrip((before) => ({
          ...before,
          startDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        }))
      }}
      legs={legs}
      focused={focused}
      onLeg={focusLeg}
      onRoute={plan.choose}
      openStop={openStop}
      onStop={setOpenStop}
      onNights={(id, nights) => setTrip((now) => setNights(now, id, nights))}
      onRemove={(id) => {
        setOpenStop(null)
        setFocused(null)
        setTrip((now) => removeStop(now, id))
      }}
      onReplay={() =>
        follow(() => {
          setFocused(null)
          plan.replay()
        })
      }
      onWhole={() => focusLeg(null)}
      onReset={() =>
        follow(() => {
          setFocused(null)
          setOpenStop(null)
          setSaved((now) => ({ ...freshTrip(), pins: now.pins }))
        })
      }
      onSkip={plan.skip}
      solving={solving && !failed}
      onCollapse={() => setShowSidebar(false)}
      onAsk={(question) =>
        answerTrip(
          question,
          trip,
          legs.map((leg) => (leg.phase === 'done' ? leg.route : null)),
        )
      }
    />
  )
  const layersPanel = (
    <LayersPanel
      isOn={isOn}
      onToggle={toggle}
      onClear={() => {
        setLayersOn([])
        setPlacesOn([])
        setPicked(null)
      }}
      counts={counts}
      basemap={basemap}
      dark={dark}
      pins={pins}
      onClose={() => setPanel(false)}
    />
  )
  const nights = arrivalDates(trip).length

  return (
    <MapSectionLayout
      sidebar={!wide && panel ? layersPanel : sidebar}
      showDesktopSidebar={showSidebar}
      onToggleDesktopSidebar={() => setShowSidebar((open) => !open)}
      desktopSidebarWidth={384}
      mobilePeekTitle={!wide && panel ? 'Layers' : trip.name}
      mobilePeekSubtitle={!wide && panel ? 'Tap a layer to turn it on' : `${nights} stops`}
      mobileSnapTo={!wide && panel ? 'half' : undefined}
      mobileSnapKey={panel ? 'layers' : 'trip'}
      onMobileSheetStateChange={(state) => setSheetUp(state !== 'collapsed')}
      rightSidebar={wide && panel ? layersPanel : undefined}
      showDesktopRightSidebar={panel}
      onToggleDesktopRightSidebar={() => setPanel((open) => !open)}
      desktopRightSidebarWidth={320}
      table={table}
    >
      <Map
        styles={styles}
        center={start.center}
        zoom={start.zoom}
        minZoom={2}
        maxZoom={18}
        loader="spinner"
        controls={<MapControls position="bottom-right" showZoom={false} showCompass showLocate />}
      >
        <MapTableBridge table={table} />
        {shown.map((layer) => (
          <CatalogueLayer
            key={layer.id}
            layer={layer}
            hours={hours}
            choice={choices[layer.id] ?? layer.choice?.initial ?? ''}
          />
        ))}
        <TripRoutes
          legs={legs}
          active={active}
          focused={focused}
          onLeg={focusLeg}
          onRoute={plan.choose}
          dark={dark}
          plain={top !== undefined}
        />
        {placesOn.map((id) => {
          const kind = placeKind(id)
          return kind && <PlacesLayer key={id} kind={kind} pins={pins} dark={dark} onPick={setPicked} />
        })}
        <TripPins
          trip={trip}
          current={lit}
          onStop={(id) => {
            setOpenStop(id)
            setShowSidebar(true)
          }}
        />
        {picked && (
          <PlaceCard
            key={`${picked.kind.id}-${picked.id}`}
            place={picked}
            pinned={isPinned(picked)}
            onPin={() => togglePin(picked)}
            onAdd={() => addStop(picked)}
            onClose={() => setPicked(null)}
          />
        )}
        <TripCamera
          target={target}
          insets={{ top: 90, right: 90, bottom: 70, left: 70 }}
          calm={calm}
          following={following}
          onTaken={() => setFollowing(false)}
        />
        <ViewBounds onChange={onView} />
        <MapCursorReadout
          read={readAt}
          delayMs={speaking.some(({ draw }) => draw.kind !== 'features') ? 120 : 0}
          disabled={!speaking.length}
        />
        <LabelsOnTop />
        <div
          data-map-chrome=""
          className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col items-end gap-2 max-md:top-16 [&>*]:pointer-events-auto"
        >
          <MapChrome
            basemap={basemap}
            onBasemap={setBasemap}
            panelOpen={panel}
            onPanel={() => setPanel((open) => !open)}
            onSearch={() => setSearching(true)}
            count={layersOn.length + placesOn.length}
          />
          <LegendPills
            layers={wide || !sheetUp ? shown : []}
            choices={choices}
            onChoice={(id, value) => setChoices((now) => ({ ...now, [id]: value }))}
            onOff={(id) => setLayersOn((on) => on.filter((other) => other !== id))}
            zoom={view?.zoom ?? start.zoom}
            failed={hours.times.length ? null : hours.error}
          />
          {failed && (
            <InlineAlert tone="error" title="The road network did not load">
              <TextButton onClick={load}>Try again</TextButton>
            </InlineAlert>
          )}
        </div>
        {timed && buckets.length > 1 && (wide || !sheetUp) && (
          <MapTimeline
            buckets={buckets}
            value={hourIndex}
            onValueChange={(index) => setHour(hours.times[index] ?? null)}
            label={`${timed.label}, hour shown`}
            placement="map-overlay"
          />
        )}
      </Map>
      <TripSearch
        open={searching}
        onOpenChange={setSearching}
        isOn={isOn}
        onToggle={toggle}
        counts={counts}
        basemap={basemap}
        dark={dark}
        pins={pins}
      />
    </MapSectionLayout>
  )
}
