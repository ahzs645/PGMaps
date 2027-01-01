/**
 * Trips (`/trips`): plan days of stops on a map, tick them off, and share the whole trip as a link
 * or a file (docs/library-and-sharing.md, **Trips**). A shared trip opens here as a preview; saving
 * it, or adding what is new in it to the copy already kept, is one optional click.
 */
import {
  ArrowLeft,
  CloudDownload,
  Download,
  ExternalLink,
  FileUp,
  Link2,
  ListChecks,
  MapPin,
  Plus,
  Route as RouteIcon,
} from 'lucide-react'
import type { Map as MapInstance } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { useTransitOverlay } from '@/components/map/useTransitOverlay'
import { useSavedMapStyles } from '@/components/map/savedMapStyles'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CopyButton } from '@/components/ui/copy-button'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { MapGoTo } from '@/components/ui/map-go-to'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { BC_CENTER } from '@/components/ui/map-styles'
import { MapTableToolbar } from '@/components/ui/map-toolbar'
import { shareOrigins } from '@/lib/library/web/useLibrary'
import { useOfflineTool } from '@/lib/offline/offlineTools'
import { useOnline } from '@/lib/offline/useOnline'
import { FILE_MAX_BYTES, SHARE_FRAGMENT, readShareFile, readShareLink } from '@/lib/share/envelope'
import { ToolState } from '@/lib/state/web/ToolState'
import {
  MAX_DAY_STOPS,
  MAX_TITLE_LENGTH,
  createStop,
  createTrip,
  dayDate,
  mergeTrips,
  tripProgress,
  tripStops,
  type Trip,
  type TripStop,
} from '@/lib/trips/model'
import { tripAreas } from '@/lib/trips/areas'
import { readTripPlace } from '@/lib/trips/place'
import { readSharedTrip, tripShareFile, tripShareLink } from '@/lib/trips/share'
import { SiteTripError, fetchSiteTrip, tripSite, type TripSite } from '@/lib/trips/site'
import { useTripStreets } from '@/lib/trips/web/useTripStreets'
import { useTrips } from '@/lib/trips/web/useTrips'
import { useKeptTrips } from '@/lib/tripOptions/web/useTripOptions'
import { cn } from '@/lib/utils'
import { downloadText } from '@/lib/download'
import { DraftField } from './trips/DraftField'
import { TripDays } from './trips/TripDays'
import { PickPlace, TripMap } from './trips/TripMap'
import { TripOffline } from './trips/TripOffline'

type Opened = { shared: { trip: Trip; skipped: number } | null; error: string | null; site?: TripSite }
const NOTHING: Opened = { shared: null, error: null }
const attempt = (read: () => { trip: Trip; skipped: number }): Opened => {
  try {
    return { shared: read(), error: null }
  } catch (error) {
    return { shared: null, error: error instanceof Error ? error.message : String(error) }
  }
}
// Only the fragment is read, whichever site the link names: the whole trip is in it and nothing is
// fetched, so a trip shared from another site that writes this format opens here too.
const openLink = (link: string) => {
  const at = link.indexOf(SHARE_FRAGMENT)
  return attempt(() => readSharedTrip(readShareLink(at < 0 ? link : link.slice(at), shareOrigins())))
}
const readAddress = () => (window.location.hash.startsWith(SHARE_FRAGMENT) ? openLink(window.location.hash) : NOTHING)

const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`
const tripTitle = (trip: Trip) => trip.name || 'Untitled trip'

interface StopRow {
  stop: TripStop
  day: number
  date: string
  order: number
}
const STOP_COLUMNS = [
  numberColumn<StopRow>('day', 'Day', (row) => row.day),
  textColumn<StopRow>('date', 'Date', (row) => row.date),
  numberColumn<StopRow>('order', 'Stop', (row) => row.order),
  textColumn<StopRow>('time', 'Time', (row) => row.stop.time),
  textColumn<StopRow>('name', 'Place', (row) => row.stop.name, { width: 220 }),
  textColumn<StopRow>('done', 'Done', (row) => (row.stop.done ? 'Yes' : 'No')),
  textColumn<StopRow>('note', 'Note', (row) => row.stop.note, { width: 260 }),
]

/** On a phone the sheet covers the lower half of the map: a place is shown in the middle of what is left. */
const onPhone = () => window.innerWidth < 768
function showPlace(map: MapRef | null, center: [number, number], zoom: number) {
  map?.flyTo({ center, zoom, offset: [0, onPhone() ? -window.innerHeight * 0.25 : 0] })
}

/** Where a click on the map goes: a new stop, or a stop already in the trip. */
type Picking = { for: 'new' } | { for: 'stop'; id: string }

function TripsPage() {
  const { trips, error: storageError, save, change, remove } = useTrips()
  const [params, setParams] = useSearchParams()
  const mapRef = useRef<MapRef>(null)
  const [map, setMap] = useState<MapInstance | null>(null)
  const transit = useTransitOverlay(map)
  const planned = useKeptTrips()
  const navigate = useNavigate()
  // The fragment is read once, as the page starts, and dropped from the address, so a reload or a
  // copied address does not carry the share on.
  const [opened, setOpened] = useState(readAddress)
  const [selected, setSelected] = useState<string | null>(null)
  const [picking, setPicking] = useState<Picking | null>(null)
  const [draft, setDraft] = useState<{ at: [number, number]; name: string } | null>(null)
  const [dayId, setDayId] = useState('')
  const [newName, setNewName] = useState('')
  const [link, setLink] = useState('')
  const [reading, setReading] = useState<string | null>(null)
  const [showSaved, setShowSaved] = useState(false)
  const online = useOnline()
  useOfflineTool('trips')

  /** A share link holds its trip. A site's plain address is asked for the trip it publishes. */
  const openTyped = useCallback(async (typed: string) => {
    const site = tripSite(typed)
    if (!site) return setOpened(openLink(typed.trim()))
    setOpened(NOTHING)
    setReading(site.host)
    try {
      setOpened({ shared: readSharedTrip(await fetchSiteTrip(site, fetch)), error: null })
    } catch (error) {
      setOpened({
        shared: null,
        error: error instanceof Error ? error.message : String(error),
        site: error instanceof SiteTripError ? site : undefined,
      })
    } finally {
      setReading(null)
    }
  }, [])
  // An address typed in Mini maps comes in the history state, never in this page's address: a link
  // must not make a visitor's browser ask another site for something.
  const handed = (useLocation().state as { tripSite?: unknown } | null)?.tripSite
  useEffect(() => {
    if (typeof handed !== 'string') return
    window.history.replaceState({ ...window.history.state, usr: null }, '')
    void Promise.resolve().then(() => openTyped(handed))
  }, [handed, openTyped])

  const openId = params.get('trip')
  const saved = trips?.find((trip) => trip.id === openId) ?? null
  const shared = opened.shared?.trip ?? null
  const mine = (shared && trips?.find((trip) => trip.id === shared.id)) || null
  const merged = useMemo(() => (shared && mine ? mergeTrips(mine, shared) : null), [shared, mine])
  const trip = merged?.trip ?? shared ?? saved
  // Kept by one of its stops, since an area has no name of its own and changes with the trip.
  const [areaStop, setAreaStop] = useState('')
  const areas = useMemo(() => (trip ? tripAreas(trip) : []), [trip])
  const area = areas.length > 1 ? areas.find(({ stops }) => stops.includes(areaStop)) : undefined
  const only = useMemo(() => area && new Set(area.stops), [area])
  const offline = useTripStreets(saved?.id ?? null)
  const drawn = (!online || showSaved) && !shared ? offline.streets : undefined
  const savedStyles = useSavedMapStyles(drawn?.map, drawn?.overview)

  const fit = useCallback((shown: Trip | null, within?: ReadonlySet<string>) => {
    const map = mapRef.current
    const at = shown
      ? tripStops(shown).flatMap((stop) => (stop.at && (!within || within.has(stop.id)) ? [stop.at] : []))
      : []
    if (!map || !at.length) return
    const lng = at.map((point) => point[0])
    const lat = at.map((point) => point[1])
    map.fitBounds(
      [
        [Math.min(...lng), Math.min(...lat)],
        [Math.max(...lng), Math.max(...lat)],
      ],
      {
        padding: onPhone() ? { top: 70, left: 40, right: 40, bottom: window.innerHeight * 0.55 } : 70,
        maxZoom: 15,
      },
    )
  }, [])

  // Frame a trip when it opens, not at every edit.
  const shownRef = useRef(trip)
  const onlyRef = useRef(only)
  useEffect(() => {
    shownRef.current = trip
    onlyRef.current = only
  })
  const shownId = trip && (shared ? 'shared:' : '') + trip.id
  useEffect(() => {
    if (shownId) fit(shownRef.current, onlyRef.current)
  }, [shownId, areaStop, fit])

  useEffect(() => {
    const clear = () => {
      if (window.location.hash.startsWith(SHARE_FRAGMENT))
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    clear()
    // A link opened while the page is already here changes only the fragment: read it too.
    const onHashChange = () => {
      if (!window.location.hash.startsWith(SHARE_FRAGMENT)) return
      setOpened(readAddress())
      clear()
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const open = useCallback(
    (id: string | null) => {
      setOpened(NOTHING)
      setSelected(null)
      setAreaStop('')
      setPicking(null)
      setDraft(null)
      setParams(id ? { trip: id } : {})
    },
    [setParams],
  )

  const select = useCallback((id: string | null) => {
    setSelected(id)
    const stop = id && shownRef.current && tripStops(shownRef.current).find((candidate) => candidate.id === id)
    const map = mapRef.current
    if (stop && stop.at && map) showPlace(map, stop.at, Math.max(map.getZoom(), 14))
  }, [])

  const edit = useCallback((next: (trip: Trip) => Trip) => openId && void change(openId, next), [change, openId])

  const pick = useCallback(
    (at: [number, number]) => {
      setPicking(null)
      if (picking?.for === 'stop') {
        const placed = createStop('', at).at
        edit((t) => ({
          ...t,
          days: t.days.map((day) => ({
            ...day,
            stops: day.stops.map((stop) => (stop.id === picking.id ? { ...stop, at: placed } : stop)),
          })),
        }))
      } else setDraft({ at, name: '' })
    },
    [picking, edit],
  )

  const days = saved?.days ?? []
  const day = days.find((candidate) => candidate.id === dayId) ?? days.at(-1)
  const addDraft = () => {
    if (!draft?.name.trim() || !day) return
    const stop = createStop(draft.name, draft.at)
    edit((t) => ({ ...t, days: t.days.map((d) => (d.id === day.id ? { ...d, stops: [...d.stops, stop] } : d)) }))
    // A stop somewhere else is not hidden by the area that was open.
    if (area) setAreaStop(stop.id)
    setDraft(null)
  }

  const rows = useMemo<StopRow[]>(
    () =>
      (trip?.days ?? []).flatMap((d, index) =>
        d.stops.map((stop, order) => ({
          stop,
          day: index + 1,
          date: trip ? dayDate(trip, index) : '',
          order: order + 1,
        })),
      ),
    [trip],
  )
  const sources = useMemo(
    () => [
      defineTableSource<StopRow>({
        id: 'stops',
        label: 'Stops',
        rows,
        columns: STOP_COLUMNS,
        getRowId: (row) => row.stop.id,
        getRowCenter: (row) => row.stop.at,
        emptyMessage: 'Open a trip to see its stops.',
      }),
    ],
    [rows],
  )
  const table = useMapTable({
    sources,
    flyOnSelect: false,
    inlineButton: true,
    selectedRowId: selected,
    onSelectRow: (row: StopRow) => select(row.stop.id),
  })

  const summary = (shown: Trip) => {
    const { stops, done } = tripProgress(shown)
    return `${plural(shown.days.length, 'day')} · ${plural(stops, 'stop')}${done ? ` · ${done} done` : ''}`
  }

  const areaPicker = areas.length > 1 && (
    <StyledSelect
      aria-label="Area"
      value={area?.stops[0] ?? ''}
      onChange={(event) => {
        setSelected(null)
        setAreaStop(event.target.value)
      }}
    >
      <option value="">All areas</option>
      {areas.map(({ name, stops }) => (
        <option key={stops[0]} value={stops[0]}>
          Around {name} · {plural(stops.length, 'stop')}
        </option>
      ))}
    </StyledSelect>
  )

  const preview = shared && (
    <SidebarSection title={tripTitle(shared)} subtitle={summary(shared)}>
      <div className="space-y-3" data-testid="shared-trip">
        {merged ? (
          merged.news.added || merged.news.done || merged.news.leftOut ? (
            <InlineAlert title="You already have this trip">
              This copy adds {plural(merged.news.added, 'stop')} and marks {merged.news.done} of yours done. Nothing of
              yours is removed or overwritten.
              {merged.news.leftOut > 0 && ` ${plural(merged.news.leftOut, 'stop')} will not fit and are left out.`}
            </InlineAlert>
          ) : (
            <InlineAlert title="You already have this trip">Your copy has every stop in this one.</InlineAlert>
          )
        ) : (
          <InlineAlert>A copy of someone’s trip. Save it to change it, tick stops off and share it on.</InlineAlert>
        )}
        {!!opened.shared?.skipped && (
          <InlineAlert tone="warning">
            {plural(opened.shared.skipped, 'entry', 'entries')} in this share could not be read.
          </InlineAlert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={!trips}
            onClick={() => {
              void save(merged?.trip ?? shared)
              open(shared.id)
            }}
          >
            {merged ? 'Add to my copy' : 'Save to my trips'}
          </Button>
          {!merged && (
            <Button
              size="sm"
              variant="outline"
              disabled={!trips || !online || offline.busy}
              onClick={() => {
                void save(shared)
                open(shared.id)
                void offline.download(shared)
              }}
            >
              <CloudDownload /> Save for offline
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => open(mine?.id ?? null)}>
            {mine ? 'Keep mine as it is' : 'Close'}
          </Button>
        </div>
        {areaPicker}
        <TripDays trip={merged?.trip ?? shared} only={only} selected={selected} onSelect={select} />
      </div>
    </SidebarSection>
  )

  const shareUrl = useMemo(() => saved && tripShareLink(saved), [saved])
  const editor = saved && (
    <>
      <SidebarSection>
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_9rem] gap-2">
            <FormField label="Trip">
              <DraftField
                className={FORM_INPUT_CLASS}
                maxLength={MAX_TITLE_LENGTH}
                required
                value={saved.name}
                onCommit={(name) => edit((t) => ({ ...t, name }))}
              />
            </FormField>
            <FormField label="First day">
              <input
                type="date"
                className={FORM_INPUT_CLASS}
                value={saved.startDate}
                onChange={(event) => {
                  const startDate = event.target.value
                  edit((t) => ({ ...t, startDate }))
                }}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {shareUrl && (
              <CopyButton
                className={buttonVariants({ size: 'sm' })}
                text={shareUrl}
                copiedLabel="Link copied"
                data-testid="copy-trip-link"
              >
                <Link2 /> Copy share link
              </CopyButton>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const file = tripShareFile(saved)
                downloadText(file.text, file.name, 'application/json')
              }}
            >
              <Download /> Share file
            </Button>
            <ConfirmRemoveButton
              label={`Remove ${tripTitle(saved)}`}
              question="Remove this trip?"
              detail="Only this browser’s copy goes. Links you sent still open."
              onConfirm={() => {
                void remove(saved.id)
                open(null)
              }}
            />
          </div>
          <p className="text-2xs leading-4 text-muted-foreground">
            {shareUrl
              ? 'The link holds a copy of the whole trip, notes included. Whoever opens it can add to it and send you a link back; opening that adds what is new to yours.'
              : 'This trip is too long for a link. Send the file instead; it opens in PGMaps the same way.'}
          </p>
        </div>
      </SidebarSection>
      <TripOffline trip={saved} offline={offline} online={online} showSaved={showSaved} onShowSaved={setShowSaved} />
      <SidebarSection title="Add a stop">
        {draft ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              addDraft()
            }}
          >
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <FormField label="Name of the stop">
                <input
                  autoFocus
                  className={FORM_INPUT_CLASS}
                  maxLength={MAX_TITLE_LENGTH}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </FormField>
              <FormField label="Day">
                <StyledSelect value={day?.id} onChange={(event) => setDayId(event.target.value)}>
                  {days.map((option, index) => (
                    <option key={option.id} value={option.id} disabled={option.stops.length >= MAX_DAY_STOPS}>
                      Day {index + 1}
                    </option>
                  ))}
                </StyledSelect>
              </FormField>
            </div>
            <div className="flex gap-2">
              <Button
                size="xs"
                type="submit"
                disabled={!draft.name.trim() || (day?.stops.length ?? 0) >= MAX_DAY_STOPS}
              >
                Add stop
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setDraft(null)} type="button">
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-2">
            <MapGoTo
              read={readTripPlace}
              label="A BC address or place, a coordinate or a Google Maps link"
              placeholder="Place, coordinate or map link"
              onGo={(place) => {
                const typed = /^-?\d+\.\d+, -?\d+\.\d+$/.test(place.name)
                setDraft({ at: [place.lng, place.lat], name: typed ? '' : place.name })
                showPlace(mapRef.current, [place.lng, place.lat], 15)
              }}
            />
            <Button
              size="xs"
              variant={picking ? 'secondary' : 'outline'}
              aria-pressed={!!picking}
              onClick={() => setPicking(picking ? null : { for: 'new' })}
            >
              <MapPin /> {picking ? 'Click the map, or cancel' : 'Pick on the map'}
            </Button>
          </div>
        )}
      </SidebarSection>
      <SidebarSection title="Days" subtitle={summary(saved)}>
        {areaPicker && <div className="mb-3">{areaPicker}</div>}
        <TripDays
          trip={saved}
          only={only}
          selected={selected}
          onSelect={select}
          onChange={edit}
          onPlace={(id) => setPicking({ for: 'stop', id })}
        />
      </SidebarSection>
    </>
  )

  const list = (
    <>
      <SidebarSection title="New trip">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!newName.trim()) return
            const created = createTrip(newName)
            void save(created)
            setNewName('')
            open(created.id)
          }}
        >
          <input
            className={cn(FORM_INPUT_CLASS, 'min-w-0 flex-1')}
            aria-label="Name of the new trip"
            placeholder="Weekend in Jasper"
            maxLength={MAX_TITLE_LENGTH}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button size="field" type="submit" disabled={!newName.trim()}>
            <Plus /> Start
          </Button>
        </form>
      </SidebarSection>
      <SidebarSection title="Open a shared trip">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void openTyped(link)
            setLink('')
          }}
        >
          <input
            className={cn(FORM_INPUT_CLASS, 'min-w-0 flex-1')}
            aria-label="Trip link"
            inputMode="url"
            autoComplete="off"
            placeholder="Trip link or a site’s address"
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
          <Button size="field" type="submit" variant="outline" disabled={!link.trim() || !!reading}>
            Open
          </Button>
          <FileButton
            label="Trip file"
            size="field"
            accept=".json,application/json"
            onFiles={([file]) => {
              if (file.size > FILE_MAX_BYTES) return setOpened({ shared: null, error: 'Choose a file up to 8 MB.' })
              void file.text().then((text) => setOpened(attempt(() => readSharedTrip(readShareFile(text)))))
            }}
          >
            <FileUp /> File
          </FileButton>
        </form>
      </SidebarSection>
      <SidebarSection title="My trips">
        {trips?.length || planned?.length ? (
          <ul className="divide-y overflow-hidden rounded-md border bg-card">
            {planned?.map((item) => (
              <li key={`planned/${item.id}`}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted focus-visible:outline-offset-[-2px]"
                  onClick={() => void navigate(`/dev/trip-options?trip=${encodeURIComponent(item.id)}`)}
                >
                  <ListChecks aria-hidden className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.title}</span>
                    <span className="block text-xs text-muted-foreground">With options, prices and bookings</span>
                  </span>
                </button>
              </li>
            ))}
            {trips?.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted focus-visible:outline-offset-[-2px]"
                  onClick={() => open(item.id)}
                >
                  <RouteIcon aria-hidden className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{tripTitle(item)}</span>
                    <span className="block text-xs text-muted-foreground">{summary(item)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            {trips ? 'No trips yet. Name one above, or open a link someone sent you.' : 'Reading your trips…'}
          </p>
        )}
        <p className="mt-3 text-2xs leading-4 text-muted-foreground">
          Kept in this browser only.{' '}
          <Link className="underline" to="/dev/trip-options">
            Compare hotels, prices and bookings for a trip
          </Link>
        </p>
      </SidebarSection>
    </>
  )

  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      titleClassName="text-base"
      title="Trips"
      // The header is what a phone still shows while the sheet is out of the way.
      subtitle={picking ? 'Tap the map to place the stop' : 'Plan days and stops, tick them off, share the plan'}
      back={
        (shared || saved) && (
          <Button variant="ghost" size="icon-xs" aria-label="Back to my trips" onClick={() => open(null)}>
            <ArrowLeft />
          </Button>
        )
      }
    >
      {reading && (
        <SidebarSection>
          <p role="status" className="text-xs">
            Asking {reading} for its trip…
          </p>
        </SidebarSection>
      )}
      {(opened.error || storageError) && (
        <SidebarSection>
          {opened.error && (
            <InlineAlert tone="error" title="This trip could not be opened">
              {opened.error}
              {opened.site && (
                <>
                  {' '}
                  The site may be able to send its trip here instead.
                  <Button asChild size="sm" variant="outline" className="mt-2 flex w-fit">
                    <a href={opened.site.handoff}>
                      Get it from {opened.site.host} <ExternalLink />
                    </a>
                  </Button>
                </>
              )}
            </InlineAlert>
          )}
          {storageError && <InlineAlert tone="error">{storageError}</InlineAlert>}
        </SidebarSection>
      )}
      {openId && trips && !saved && !shared && (
        <SidebarSection>
          <InlineAlert tone="warning">This trip is not in this browser. Open its share link instead.</InlineAlert>
        </SidebarSection>
      )}
      {preview || editor || list}
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      mobileSnapTo={picking ? 'collapsed' : draft ? 'half' : undefined}
      mobileSnapKey={picking ? 'picking' : draft ? 'naming' : 'editing'}
      selectedFeatureMobilePeek={{
        title: trip ? tripTitle(trip) : 'Trips',
        subtitle: trip ? summary(trip) : 'Plan and share a trip',
      }}
    >
      <Map
        ref={mapRef}
        center={BC_CENTER}
        zoom={5}
        styles={savedStyles}
        controls={<MapControls position="top-right" />}
        onMapCreate={(created) => {
          setMap(created)
          created.once('load', () => fit(shownRef.current, onlyRef.current))
        }}
      >
        <MapTableBridge table={table} />
        {transit.layers}
        {trip && <TripMap trip={trip} only={only} selected={selected} onSelect={select} />}
        {picking && <PickPlace onPick={pick} />}
      </Map>
      <MapTableToolbar table={table.action} actions={transit.actions} status={transit.status} />
    </MapSectionLayout>
  )
}

export default function Trips() {
  return (
    <ToolState>
      <TripsPage />
    </ToolState>
  )
}
