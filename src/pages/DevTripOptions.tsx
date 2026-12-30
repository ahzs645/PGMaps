/**
 * Trip options (`/dev/trip-options`): work through what a trip still has to decide (docs/trip-options.md). It opens a
 * trip package from a file, prices every option through the whole trip, shows it on the map, and writes the package
 * back out. Nothing about any one trip is in this page or this repository.
 */
import { ArrowLeft, Download, FileJson, Route as RouteIcon, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { BC_CENTER } from '@/components/ui/map-styles'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar } from '@/components/ui/tab-bar'
import { downloadBlob } from '@/lib/download'
import { ToolState } from '@/lib/state/web/ToolState'
import { carryWork } from '@/lib/tripOptions/build'
import { exportTripPackage, openTripPackage, packageName, tripJson } from '@/lib/tripOptions/files'
import { converted, duration, money } from '@/lib/tripOptions/format'
import type { LngLat, TripOptions } from '@/lib/tripOptions/model'
import { tripReceipt } from '@/lib/tripOptions/receipt'
import { compareOptions, resolveTrip, tripDecisions } from '@/lib/tripOptions/resolve'
import { toTrip } from '@/lib/tripOptions/toTrip'
import {
  putTripOptions,
  readKeptPackage,
  readKeptTrip,
  removeTripOptions,
  type KeptPackage,
} from '@/lib/tripOptions/web/tripOptionsStore'
import { usePackagePhotos } from '@/lib/tripOptions/web/usePackagePhotos'
import { useKeptTrips, useTripOptions } from '@/lib/tripOptions/web/useTripOptions'
import { putTrip } from '@/lib/trips/web/tripStore'
import { BookingsPanel } from './dev-trip-options/BookingsPanel'
import { DaysPanel } from './dev-trip-options/DaysPanel'
import { DecisionList } from './dev-trip-options/DecisionList'
import { DecisionPanel } from './dev-trip-options/DecisionPanel'
import { PartyControl } from './dev-trip-options/PartyControl'
import { OptionsMap } from './dev-trip-options/OptionsMap'
import { PlansPanel } from './dev-trip-options/PlansPanel'
import { ReceiptPanel } from './dev-trip-options/ReceiptPanel'
import { StartPanel } from './dev-trip-options/StartPanel'
import { boundsOf, dayLines, optionPins, placePins, tripLines } from './dev-trip-options/mapContent'
import { plural } from './dev-trip-options/shared'
import { optionRowId, optionRows, tableSources } from './dev-trip-options/tables'
import { useTripOptionsTools } from './dev-trip-options/useTripOptionsTools'

const VIEWS = [
  { value: 'decide', label: 'Decide' },
  { value: 'bookings', label: 'Book' },
  { value: 'days', label: 'Days' },
  { value: 'plans', label: 'Plans' },
  { value: 'receipt', label: 'Receipt' },
] as const
type View = (typeof VIEWS)[number]['value']
const isView = (value: string | null): value is View => VIEWS.some((view) => view.value === value)

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const onPhone = () => window.innerWidth < 768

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
  const { trip, error: storageError, canUndo, edit, undo } = useTripOptions(id)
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

  const go = useCallback(
    (to: { trip?: string | null; view?: View; decision?: string | null; day?: number | null }) => {
      setFocused(null)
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
          at.view
            ? { view: at.view }
            : at.day === undefined
              ? { view: 'decide', decision: at.decision }
              : { view: 'days', day: at.day },
        ),
      [go],
    ),
    open: useCallback((tripId) => go({ trip: tripId, view: 'decide' }), [go]),
    start: keep,
    exportPackage,
  })

  // --- Map and table -----------------------------------------------------------------------------

  const rows = useMemo(() => (trip && decision ? compareOptions(trip, decision) : []), [trip, decision])
  const drawn = useMemo(() => {
    if (!trip || !now) return { lines: [], places: [], options: [] }
    const options = decision ? optionPins(trip, decision, rows) : []
    const only = day === null ? null : now.days[day]
    return {
      lines: only ? dayLines(trip, only) : tripLines(trip, now),
      places: options.length ? [] : placePins(trip, only ? [only] : now.days),
      options,
    }
  }, [trip, now, decision, rows, day])

  const frame = useMemo(() => {
    const points: LngLat[] = drawn.options.length
      ? drawn.options.map(({ at }) => at)
      : [...drawn.lines.flatMap(({ coordinates }) => coordinates), ...drawn.places.map(({ at }) => at)]
    return boundsOf(points)
  }, [drawn])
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
  const frameKey = [trip?.id, decision?.id, day].join('|')
  useEffect(fit, [frameKey, fit])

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

  const open = trip && now && receipt && (
    <>
      <SidebarSection>
        <div className="space-y-3">
          <StatGroup
            variant="tiles"
            size="sm"
            aria-label="The plan now"
            items={[
              { label: 'Total', value: money(now.total, trip.currency), note: converted(trip, now.total) || undefined },
              { label: 'Still to pay', value: money(now.remaining, trip.currency) },
              {
                label: 'A day',
                value: money(receipt.perDay, trip.currency),
                note: `${duration(now.travelMinutes)} travel`,
              },
            ]}
          />
          <PartyControl trip={trip} party={now.party} edit={edit} />
          {!decision &&
            view !== 'bookings' &&
            now.unused.map(({ decision: at, option, paid }) => (
              <InlineAlert key={option.id} tone="warning" title="A booking is not in this plan">
                {option.title}
                {paid > 0 && `, ${money(paid, trip.currency)} paid`}.{' '}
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
        (decision ? (
          <DecisionPanel
            key={decision.id}
            trip={trip}
            now={now}
            decision={decision}
            rows={rows}
            photos={photos}
            focused={focused}
            onFocus={setFocused}
            edit={edit}
            onBack={() => go({ decision: null })}
          />
        ) : (
          <DecisionList trip={trip} now={now} onOpen={(next) => go({ decision: next })} edit={edit} />
        ))}
      {view === 'bookings' && (
        <BookingsPanel
          trip={trip}
          now={now}
          edit={edit}
          onDecision={(next) => go({ view: 'decide', decision: next })}
        />
      )}
      {view === 'days' && (
        <DaysPanel trip={trip} now={now} receipt={receipt} day={day} onDay={(next) => go({ day: next })} edit={edit} />
      )}
      {view === 'plans' && (
        <PlansPanel trip={trip} now={now} scenario={scenario} onScenario={setScenario} edit={edit} />
      )}
      {view === 'receipt' && <ReceiptPanel trip={trip} now={now} receipt={receipt} edit={edit} />}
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
        subtitle: trip && now ? money(now.total, trip.currency) : 'Compare what a trip still has to decide',
      }}
    >
      <Map
        ref={mapRef}
        center={BC_CENTER}
        zoom={5}
        controls={<MapControls position="top-right" />}
        onMapCreate={(map) => {
          map.once('load', fit)
        }}
      >
        <MapTableBridge table={table} />
        {trip && (
          <OptionsMap
            {...drawn}
            faint={drawn.options.length > 0}
            focused={focused}
            onOption={setFocused}
            onDay={(next) => go({ view: 'days', day: next })}
          />
        )}
      </Map>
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
