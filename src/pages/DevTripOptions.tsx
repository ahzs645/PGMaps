/**
 * Trip options (`/dev/trip-options`): work through what a trip still has to decide (docs/trip-options.md). It opens a
 * trip package from a file, prices every option through the whole trip, shows it on the map, and writes the package
 * back out. Nothing about any one trip is in this page or this repository.
 */
import { ArrowLeft, Download, FileJson, Route as RouteIcon, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapInstance, MapMouseEvent } from 'maplibre-gl'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { useIsMobile } from '@/hooks/useIsMobile'
import { CheckboxField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { BC_CENTER } from '@/components/ui/map-styles'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar } from '@/components/ui/tab-bar'
import { downloadBlob } from '@/lib/download'
import { ToolState } from '@/lib/state/web/ToolState'
import { readAlso, shown } from '@/lib/tripOptions/currency'
import { carryWork } from '@/lib/tripOptions/build'
import { exportTripPackage, openTripPackage, packageName, tripJson } from '@/lib/tripOptions/files'
import { duration } from '@/lib/tripOptions/format'
import type { LngLat, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { tripReceipt } from '@/lib/tripOptions/receipt'
import { tripThings } from '@/lib/tripOptions/things'
import {
  areaOf,
  destinations,
  staysByReach,
  tripAreas,
  tripJourneys,
  tripPlaces,
  tripStations,
} from '@/lib/tripOptions/places'
import { compareOptions, findOption, resolveTrip, tripDecisions, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { toTrip } from '@/lib/tripOptions/toTrip'
import {
  putTripOptions,
  readKeptPackage,
  readKeptTrip,
  removeTripOptions,
  type KeptPackage,
} from '@/lib/tripOptions/web/tripOptionsStore'
import { useDailyRates } from '@/lib/tripOptions/web/useDailyRates'
import { usePackagePhotos } from '@/lib/tripOptions/web/usePackagePhotos'
import { useKeptTrips, useTripOptions } from '@/lib/tripOptions/web/useTripOptions'
import { putTrip } from '@/lib/trips/web/tripStore'
import { BookingsPanel } from './dev-trip-options/BookingsPanel'
import { DaysPanel } from './dev-trip-options/DaysPanel'
import { DecisionList, whenOf } from './dev-trip-options/DecisionList'
import { DecisionPanel } from './dev-trip-options/DecisionPanel'
import { opensWide } from './dev-trip-options/optionGroups'
import { PartyControl } from './dev-trip-options/PartyControl'
import { OptionsMap } from './dev-trip-options/OptionsMap'
import { PlacesPanel } from './dev-trip-options/PlacesPanel'
import { PlansPanel } from './dev-trip-options/PlansPanel'
import { ReceiptPanel } from './dev-trip-options/ReceiptPanel'
import { ComparisonWindow } from './dev-trip-options/ComparisonWindow'
import { RatesUsed, ShownIn } from './dev-trip-options/CurrencyControls'
import { ThingsWindow } from './dev-trip-options/ThingsWindow'
import { StartPanel } from './dev-trip-options/StartPanel'
import { TravelPanel, type TravelAt } from './dev-trip-options/TravelPanel'
import {
  areaPins,
  boundsOf,
  dayLines,
  drives,
  endPins,
  optionPins,
  placePins,
  reachLines,
  stationPins,
  travelLines,
  tripLines,
  type SpotPin,
} from './dev-trip-options/mapContent'
import { plural } from './dev-trip-options/shared'
import { optionRowId, optionRows, tableSources } from './dev-trip-options/tables'
import { useTripOptionsTools } from './dev-trip-options/useTripOptionsTools'

const VIEWS = [
  { value: 'decide', label: 'Decide' },
  { value: 'places', label: 'Places' },
  { value: 'travel', label: 'Travel' },
  { value: 'bookings', label: 'Book' },
  { value: 'days', label: 'Days' },
  { value: 'plans', label: 'Plans' },
  { value: 'receipt', label: 'Receipt' },
] as const
type View = (typeof VIEWS)[number]['value']
interface Go {
  trip?: string | null
  view?: View
  decision?: string | null
  day?: number | null
  /** The options of the decision in a dialog, for those that do not open there anyway. */
  compare?: boolean
  area?: string
  travel?: TravelAt
  /** The window over the page: the things to do, with one of them open, or a comparison by its id. */
  things?: boolean
  thing?: string | null
  comparison?: string
}
const isView = (value: string | null): value is View => VIEWS.some((view) => view.value === value)

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
/** Where a chosen stay is, of one area or the first that has any way from it. */
function chosenPlace(trip: TripOptions, area?: string): string | undefined {
  return tripDecisions(trip)
    .filter((decision) => decision.kind === 'stay' && (!area || areaOf(trip, decision) === area))
    .map((decision) => findOption(decision, trip.work.chosen[decision.id])?.place)
    .find((place) => place && destinations(trip, place).length)
}
const startOf = (trip: TripOptions) => chosenPlace(trip) ?? tripJourneys(trip)[0]?.from

const onPhone = () => window.innerWidth < 768

const opensWindow = (trip: TripOptions, id: string) => tripDecisions(trip).find((item) => item.id === id)?.window

/** A file whose trip is already here with other work in it: the person says which work stays. */
interface Clash {
  trip: TripOptions
  here: TripOptions
  from?: KeptPackage
}

function TripOptionsPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const id = params.get('trip')
  const kept = useKeptTrips()
  const { trip, error: storageError, canUndo, edit, update, undo } = useTripOptions(id)
  const daily = useDailyRates(trip, update)
  const photos = usePackagePhotos(id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clash, setClash] = useState<Clash | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [scenario, setScenario] = useState<string | null>(null)
  const mapRef = useRef<MapRef>(null)

  const asked = params.get('view')
  const view: View = isView(asked) ? asked : 'decide'
  const now = useMemo(() => (trip ? resolveTrip(trip) : null), [trip])
  const receipt = useMemo(() => (trip && now ? tripReceipt(trip, now) : null), [trip, now])
  const decisionId = view === 'decide' ? params.get('decision') : null
  const decision = useMemo(
    () => (trip && decisionId ? tripDecisions(trip).find((item) => item.id === decisionId) : undefined),
    [trip, decisionId],
  )
  const dayParam = view === 'days' && params.get('day') ? Number(params.get('day')) - 1 : null
  const day = dayParam !== null && now?.days[dayParam] ? dayParam : null

  const areas = useMemo(() => (trip ? tripAreas(trip) : []), [trip])
  const areaParam = params.get('area')
  const area = areas.find((name) => name === areaParam) ?? areas[0]
  const travel = useMemo((): TravelAt => {
    if (!trip) return {}
    const places = tripPlaces(trip)
    const known = (key: string) => {
      const value = params.get(key)
      return value && Object.hasOwn(places, value) ? value : undefined
    }
    return {
      from: known('from') ?? startOf(trip),
      to: known('to'),
      way: params.get('way') ? Number(params.get('way')) : undefined,
      station: known('station'),
    }
  }, [trip, params])
  const phone = useIsMobile()
  const [showStations, setShowStations] = useState(true)
  const [picking, setPicking] = useState<{ on: boolean; at: LngLat | null }>({ on: false, at: null })

  const go = useCallback(
    (to: Go) => {
      setFocused(null)
      setPicking({ on: false, at: null })
      setScenario(null)
      setParams((before) => {
        const next = new URLSearchParams()
        const tripId = to.trip === undefined ? before.get('trip') : to.trip
        if (tripId) next.set('trip', tripId)
        const before_ = before.get('view')
        const shown = to.view ?? (isView(before_) ? before_ : 'decide')
        if (tripId && shown !== 'decide') next.set('view', shown)
        if (tripId && to.decision) next.set('decision', to.decision)
        if (tripId && typeof to.day === 'number') next.set('day', String(to.day + 1))
        if (to.compare) next.set('compare', '1')
        if (tripId && to.area) next.set('area', to.area)
        if (tripId && to.things) next.set('things', '1')
        if (tripId && to.thing) next.set('thing', to.thing)
        if (tripId && to.comparison) next.set('comparison', to.comparison)
        for (const key of ['from', 'to', 'way', 'station'] as const) {
          const value = to.travel?.[key]
          if (tripId && value !== undefined) next.set(key, String(value))
        }
        return next
      })
    },
    [setParams],
  )

  // --- Packages in and out -----------------------------------------------------------------------

  const keep = useCallback(
    async (next: TripOptions, from?: KeptPackage) => {
      await putTripOptions(next, from)
      setClash(null)
      setError(null)
      go({ trip: next.id, view: 'decide' })
    },
    [go],
  )
  const openFile = async (file: File) => {
    setBusy(true)
    setError(null)
    setClash(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const { trip: read, root } = openTripPackage(bytes)
      const from = root === null ? undefined : { bytes, root }
      const here = await readKeptTrip(read.id)
      if (here && JSON.stringify(here.work) !== JSON.stringify(read.work)) setClash({ trip: read, here, from })
      else await keep(read, from)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const run = (work: Promise<unknown>) => void work.catch((e: unknown) => setError(message(e)))

  const exportPackage = useCallback(
    async (kind: 'zip' | 'json') => {
      if (!trip) throw Error('Open a trip first.')
      const fileName = packageName(trip, kind)
      if (kind === 'json') {
        const blob = new Blob([tripJson(trip)], { type: 'application/json' })
        downloadBlob(blob, fileName)
        return { fileName, bytes: blob.size }
      }
      const original = (await readKeptPackage(trip.id)) ?? undefined
      const bytes = exportTripPackage(trip, original)
      downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), fileName)
      return { fileName, bytes: bytes.length }
    },
    [trip],
  )
  const sendToTrips = async () => {
    if (!trip) return
    const made = toTrip(trip)
    await putTrip(made)
    await navigate(`/trips?trip=${made.id}`)
  }

  useTripOptionsTools({
    trip: trip ?? null,
    kept,
    edit,
    show: useCallback(
      (at) =>
        go(
          at.things
            ? { view: 'days', things: true, thing: at.thing }
            : at.comparison
              ? { view: 'plans', comparison: at.comparison }
              : at.view
                ? { view: at.view, area: at.area, travel: at.travel }
                : at.day === undefined
                  ? { view: 'decide', decision: at.decision }
                  : { view: 'days', day: at.day },
        ),
      [go],
    ),
    updateRates: daily.load,
    open: useCallback((tripId) => go({ trip: tripId, view: 'decide' }), [go]),
    start: keep,
    exportPackage,
  })

  // --- Map and table -----------------------------------------------------------------------------

  const rows = useMemo(() => (trip && decision ? compareOptions(trip, decision) : []), [trip, decision])
  const drawn = useMemo(() => {
    if (!trip || !now) return { lines: [], places: [], options: [], spots: [] }
    const picked: SpotPin[] = picking.at ? [{ id: 'picked', name: 'New place', at: picking.at, kind: 'picked' }] : []
    if (view === 'travel') {
      const ends = endPins(trip, travel)
      const near = showStations ? stationPins(trip, travel.from && tripPlaces(trip)[travel.from]?.area) : []
      const taken = new Set(ends.map((pin) => pin.id))
      return {
        lines: travelLines(trip, travel),
        places: [],
        options: [],
        spots: [...near.filter((pin) => !taken.has(pin.id)), ...ends],
      }
    }
    if (view === 'places') {
      const stay = tripDecisions(trip).find((item) => item.kind === 'stay' && areaOf(trip, item) === area)
      return {
        lines: [],
        places: [],
        options: stay ? optionPins(trip, stay, compareOptions(trip, stay)).filter((pin) => pin.chosen) : [],
        spots: [...(showStations ? stationPins(trip, area) : []), ...areaPins(trip, area), ...picked],
      }
    }
    const options = decision ? optionPins(trip, decision, rows) : []
    if (decision?.kind === 'stay' && options.length) {
      const option = rows.find((row) => (focused ? row.option.id === focused : row.chosen))?.option
      return {
        lines: focused ? reachLines(trip, option && staysByReach(trip, decision).get(option.id)) : [],
        places: [],
        options,
        spots: areaPins(trip, areaOf(trip, decision), true),
      }
    }
    const only = day === null ? null : now.days[day]
    const byCar = drives(trip, now, only ? [only] : now.days)
    return {
      lines: [...(only ? dayLines(trip, only) : tripLines(trip, now)), ...byCar.lines],
      places: options.length ? [] : [...placePins(trip, only ? [only] : now.days), ...byCar.places],
      options,
      spots: [],
    }
  }, [trip, now, decision, rows, day, view, travel, area, showStations, focused, picking.at])

  const planning = params.get('things') === '1'
  const comparison = trip?.comparisons.find(({ id: key }) => key === params.get('comparison'))
  const openThings = (thing: string | null = null) => go({ view: 'days', things: true, thing })
  const comparing = !!decision && (params.get('compare') === '1' || opensWide(decision))
  const frame = useMemo(() => {
    const spots = drawn.spots.filter((pin) => pin.kind !== 'station')
    if (trip && view === 'travel' && !travel.to) {
      // Everywhere it can go may be the whole country: start with what is within the hour.
      const near = destinations(trip, travel.from ?? '').filter(({ ways }) => ways[0].journey.minutes <= 60)
      const from = tripPlaces(trip)[travel.from ?? '']
      if (from && near.length) return boundsOf([from.at, ...near.map(({ place }) => place.at)])
    }
    const points: LngLat[] = drawn.options.length
      ? [...drawn.options.map(({ at }) => at), ...spots.map(({ at }) => at)]
      : [
          ...drawn.lines.flatMap(({ coordinates }) => coordinates),
          ...drawn.places.map(({ at }) => at),
          ...spots.map(({ at }) => at),
        ]
    return boundsOf(points)
  }, [drawn, trip, view, travel])
  const frameRef = useRef(frame)
  useEffect(() => {
    frameRef.current = frame
  })
  const fit = useCallback(() => {
    if (!frameRef.current) return
    mapRef.current?.fitBounds(frameRef.current, {
      padding: onPhone() ? { top: 70, left: 40, right: 40, bottom: window.innerHeight * 0.55 } : 80,
      maxZoom: 15,
    })
  }, [])
  // Frame what was opened, not every change to it: a choice should not move the map under the person.
  const frameKey = [
    ...[trip?.id, decision?.id, day],
    ...(view === 'travel' ? [travel.from, travel.to, travel.way] : view === 'places' ? ['places', area] : []),
  ].join('|')
  useEffect(fit, [frameKey, fit])

  // A click on the map while a new place is waiting for its point.
  const [map, setMap] = useState<MapInstance | null>(null)
  useEffect(() => {
    if (!map || !picking.on) return
    const pick = ({ lngLat }: MapMouseEvent) => setPicking({ on: false, at: [lngLat.lng, lngLat.lat] })
    map.getCanvas().style.cursor = 'crosshair'
    map.on('click', pick)
    return () => {
      map.off('click', pick)
      map.getCanvas().style.cursor = ''
    }
  }, [map, picking.on])
  const openWay = (index: number) => {
    const journey = trip && tripJourneys(trip)[index]
    if (!journey) return
    // The ways listed may hold this one turned round, so ask the way it is being read.
    const turned = view === 'travel' && travel.from === journey.to
    const [from, to] = turned ? [journey.to, journey.from] : [journey.from, journey.to]
    go({ view: 'travel', travel: { from, to, way: index } })
  }
  const openSpot = (pin: SpotPin) => {
    if (pin.kind === 'station')
      go({ view: 'travel', travel: { ...(view === 'travel' ? travel : {}), station: pin.id } })
    else if (pin.kind !== 'picked' && trip) {
      const from =
        view === 'travel' ? travel.from : (decision && focusedPlace) || chosenPlace(trip, area) || travel.from
      if (from !== pin.id) go({ view: 'travel', travel: { from, to: pin.id } })
    }
  }
  const focusedPlace = rows.find((row) => (focused ? row.option.id === focused : row.chosen))?.option.place

  const optionTable = useMemo(() => (trip && now ? optionRows(trip, now, decision) : []), [trip, now, decision])
  const sources = useMemo(() => tableSources(trip ?? null, now, optionTable), [trip, now, optionTable])
  const table = useMapTable({
    sources,
    flyOnSelect: false,
    selectedRowId: decision && focused ? optionRowId(decision.id, focused) : day === null ? null : `day/${day}`,
    onSelectRow: (row: unknown) => {
      if (!row || typeof row !== 'object') return
      if ('decision' in row && 'option' in row) {
        const picked = row as (typeof optionTable)[number]
        if (picked.decision.id !== decision?.id) go({ view: 'decide', decision: picked.decision.id })
        setFocused(picked.option.id)
      } else if ('plan' in row && 'index' in row) go({ view: 'days', day: (row as { index: number }).index })
    },
  })

  // --- Page --------------------------------------------------------------------------------------

  const problem = (error || storageError) && (
    <SidebarSection>
      <InlineAlert tone="error">{error ?? storageError}</InlineAlert>
    </SidebarSection>
  )
  const clashing = clash && (
    <SidebarSection title="This trip is already here">
      <div className="space-y-3 text-xs">
        <p className="leading-5">
          The choices and notes in this file differ from the ones in this browser (
          {plural(clash.here.work.log.length, 'change')} here, {clash.trip.work.log.length} in the file). The file’s
          options and prices are used either way.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              const { work, dropped } = carryWork(clash.here, clash.trip)
              run(
                keep({ ...clash.trip, work }, clash.from).then(() => {
                  if (dropped.length) setError(`Some of your work no longer fits: ${dropped.join('. ')}.`)
                }),
              )
            }}
          >
            Keep mine
          </Button>
          <Button size="sm" variant="outline" onClick={() => run(keep(clash.trip, clash.from))}>
            Use the file’s
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setClash(null)}>
            Cancel
          </Button>
        </div>
      </div>
    </SidebarSection>
  )

  const start = (
    <StartPanel
      kept={kept}
      busy={busy}
      onFile={(file) => void openFile(file)}
      onStart={(made) => run(keep(made))}
      onOpen={(tripId) => go({ trip: tripId, view: 'decide' })}
      onRemove={(tripId) => run(removeTripOptions(tripId))}
    />
  )

  const openDecision = (next: string) =>
    go({ view: 'decide', decision: next, compare: trip ? opensWindow(trip, next) : undefined })
  const seeRates = () => go({ view: 'receipt', decision: null })
  const deciding = (at: TripDecision, current: ResolvedTrip) => ({
    trip: trip!,
    now: current,
    decision: at,
    rows,
    photos,
    focused,
    onFocus: setFocused,
    edit,
    onBack: () => go({ decision: null }),
    onTravel: (from: string, to: string) => go({ view: 'travel', travel: { from, to } }),
    onPlaces: (next: string) => go({ view: 'places', area: next }),
    onRates: seeRates,
  })

  const currency = trip && (
    <div className="space-y-1.5">
      <ShownIn trip={trip} edit={edit} />
      <RatesUsed trip={trip} onRates={seeRates} />
    </div>
  )

  const open = trip && now && receipt && (
    <>
      <SidebarSection>
        <div className="space-y-3">
          {phone ? (
            <p className="flex flex-wrap items-baseline gap-x-2 text-xs" aria-label="The plan now">
              <span className="text-lg font-bold tabular-nums">{shown(trip, now.total)}</span>
              <span className="text-muted-foreground">
                {[readAlso(trip, now.total), `${shown(trip, receipt.perDay)} a day`].filter(Boolean).join(' · ')}
              </span>
            </p>
          ) : (
            <StatGroup
              variant="tiles"
              size="sm"
              aria-label="The plan now"
              items={[
                { label: 'Total', value: shown(trip, now.total), note: readAlso(trip, now.total) || undefined },
                { label: 'Still to pay', value: shown(trip, now.remaining) },
                {
                  label: 'A day',
                  value: shown(trip, receipt.perDay),
                  note: `${duration(now.travelMinutes)} travel`,
                },
              ]}
            />
          )}
          <PartyControl trip={trip} party={now.party} edit={edit}>
            {phone && currency}
          </PartyControl>
          {!phone && currency}
          {!decision &&
            view !== 'bookings' &&
            now.unused.map(({ decision: at, option, paid }) => (
              <InlineAlert key={option.id} tone="warning" title="A booking is not in this plan">
                {option.title}
                {paid > 0 && `, ${shown(trip, paid)} paid`}.{' '}
                <button type="button" className="underline" onClick={() => go({ view: 'decide', decision: at.id })}>
                  Look at {at.title.toLowerCase()}
                </button>
              </InlineAlert>
            ))}
        </div>
      </SidebarSection>
      <div className="border-b px-4">
        <TabBar
          label="Parts of the trip"
          variant="underline"
          stretch
          value={view}
          options={VIEWS}
          onChange={(next) => go({ view: next })}
        />
      </div>
      {view === 'decide' &&
        (decision && !comparing ? (
          <DecisionPanel
            key={decision.id}
            {...deciding(decision, now)}
            onCompare={() => go({ decision: decision.id, compare: true })}
          />
        ) : (
          <DecisionList trip={trip} now={now} onOpen={openDecision} onThings={openThings} edit={edit} />
        ))}
      {view === 'places' && (
        <PlacesPanel
          key={area}
          trip={trip}
          area={area}
          onArea={(next) => go({ view: 'places', area: next })}
          onDecision={(next, option) => {
            go({ view: 'decide', decision: next })
            if (option) setFocused(option)
          }}
          onTravel={(from) => go({ view: 'travel', travel: { from } })}
          onThings={openThings}
          picking={{ ...picking, set: (on) => setPicking({ on, at: null }) }}
          edit={edit}
        />
      )}
      {view === 'travel' && (
        <TravelPanel trip={trip} at={travel} onAt={(at) => go({ view: 'travel', travel: at })} edit={edit} />
      )}
      {(view === 'travel' || view === 'places') && tripStations(trip).length > 0 && (
        <SidebarSection>
          <CheckboxField label="Show stations on the map" checked={showStations} onCheckedChange={setShowStations} />
        </SidebarSection>
      )}
      {view === 'bookings' && (
        <BookingsPanel
          trip={trip}
          now={now}
          edit={edit}
          onDecision={(next) => go({ view: 'decide', decision: next })}
        />
      )}
      {view === 'days' && (
        <DaysPanel
          trip={trip}
          now={now}
          receipt={receipt}
          day={day}
          onDay={(next) => go({ day: next })}
          onThings={openThings}
          edit={edit}
        />
      )}
      {view === 'plans' && (
        <PlansPanel
          trip={trip}
          now={now}
          scenario={scenario}
          onScenario={setScenario}
          onComparison={(next) => go({ view: 'plans', comparison: next })}
          edit={edit}
        />
      )}
      {view === 'receipt' && <ReceiptPanel trip={trip} now={now} receipt={receipt} daily={daily} edit={edit} />}
      {!decision && (
        <SidebarSection title="Take it with you">
          <div className="flex flex-wrap gap-2">
            <Button size="xs" variant="outline" onClick={() => run(exportPackage('zip'))}>
              <Download aria-hidden /> Export package
            </Button>
            <Button size="xs" variant="outline" onClick={() => run(exportPackage('json'))}>
              <FileJson aria-hidden /> JSON only
            </Button>
            <Button size="xs" variant="outline" onClick={() => run(sendToTrips())}>
              <RouteIcon aria-hidden /> Send to Trips
            </Button>
          </div>
        </SidebarSection>
      )}
    </>
  )

  const large = {
    size: 'xl',
    expandable: !phone,
    className: phone ? 'h-dvh max-h-dvh rounded-none' : undefined,
    contentProps: phone ? undefined : { style: { height: '88dvh', maxWidth: 'min(80rem, 94vw)' } },
    bodyClassName: 'p-0 workspace-sm:overflow-hidden workspace-sm:p-0',
  } as const

  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      titleClassName="text-base"
      title={trip?.title ?? 'Trip options'}
      subtitle={trip ? undefined : 'Compare what a trip still has to decide'}
      back={
        id && (
          <Button variant="ghost" size="icon-xs" aria-label="All trips" onClick={() => go({ trip: null })}>
            <ArrowLeft />
          </Button>
        )
      }
      actions={
        trip && (
          <Button variant="ghost" size="icon-xs" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo}>
            <Undo2 />
          </Button>
        )
      }
    >
      {problem}
      {clashing}
      {id && trip === undefined && !storageError && (
        <SidebarSection>
          <InlineAlert loading>Reading the trip…</InlineAlert>
        </SidebarSection>
      )}
      {id && trip === null && (
        <SidebarSection>
          <InlineAlert tone="warning">This trip is not in this browser. Open its package instead.</InlineAlert>
        </SidebarSection>
      )}
      {open || ((!id || trip === null) && start)}
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      desktopSidebarWidth={420}
      mobileInitialSheetState="half"
      selectedFeatureMobilePeek={{
        title: trip?.title ?? 'Trip options',
        subtitle: trip && now ? shown(trip, now.total) : 'Compare what a trip still has to decide',
      }}
    >
      <Map
        ref={mapRef}
        center={BC_CENTER}
        zoom={5}
        controls={<MapControls position="top-right" />}
        onMapCreate={(created) => {
          setMap(created)
          created.once('load', fit)
        }}
      >
        <MapTableBridge table={table} />
        {trip && (
          <OptionsMap
            {...drawn}
            faint={view === 'decide' && drawn.options.length > 0 && !focused}
            focused={focused}
            onOption={(option) => {
              if (view === 'decide') return setFocused(option)
              const at = tripDecisions(trip).find((item) => item.options.some((other) => other.id === option))
              if (at) go({ view: 'decide', decision: at.id })
              setFocused(option)
            }}
            onWay={openWay}
            onSpot={openSpot}
            onDay={(next) => go({ view: 'days', day: next })}
          />
        )}
      </Map>
      {trip && now && decision && comparing && (
        <PanelDialog
          key={decision.id}
          title={decision.title}
          subtitle={whenOf(trip, decision)}
          {...large}
          onClose={() => go({ decision: opensWide(decision) ? null : decision.id })}
        >
          <DecisionPanel wide key={decision.id} {...deciding(decision, now)} />
        </PanelDialog>
      )}
      {trip && now && planning && (
        <PanelDialog
          title="Things to do"
          subtitle={`${plural(tripThings(trip).length, 'thing')}, ${plural(trip.dayCount, 'day')}, ${shown(trip, now.total)} in all`}
          {...large}
          onClose={() => go({ view: 'days' })}
        >
          <ThingsWindow
            trip={trip}
            now={now}
            photos={photos}
            thing={params.get('thing')}
            onThing={openThings}
            edit={edit}
            phone={phone}
          />
        </PanelDialog>
      )}
      {trip && comparison && (
        <PanelDialog
          key={comparison.id}
          title={comparison.title}
          subtitle={`${comparison.items.length} compared. Looking changes nothing.`}
          {...large}
          onClose={() => go({ view: 'plans' })}
        >
          <ComparisonWindow trip={trip} comparison={comparison} photos={photos} phone={phone} />
        </PanelDialog>
      )}
    </MapSectionLayout>
  )
}

export default function DevTripOptions() {
  return (
    <ToolState>
      <TripOptionsPage />
    </ToolState>
  )
}
