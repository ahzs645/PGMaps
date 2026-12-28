/**
 * "Download area for offline" (docs/offline-packs.md, **The web**): a shared, opt-in panel that keeps
 * an area's elevation tiles, and the forecasts a person picks, in this browser, so the map's relief
 * and terrain layers draw with no network. A page calls `useOfflinePacks()` once, renders
 * `OfflinePacksPanel` in its sidebar and `OfflinePacksMapLayer` inside its `Map` (the view, the drawn
 * outline and the packs' outlines).
 *
 * The area is the map's view, an outline drawn with the shared sketch, or a route (the page's own or a
 * saved one from the library) with a buffer on each side. Downloads run while the page is open.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { CloudDownload, Mountain, Pause, Play, RefreshCw, Snowflake, Sun, Wrench } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { useMap } from '@/components/ui/map'
import { MapGeoJsonLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapSketchDraft, SKETCH_COLOR } from '@/components/ui/map-sketch'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { formatBytes } from '@/lib/format'
import { webLibrary } from '@/lib/library/web/indexedDbBackend'
import { useLibraryRecords } from '@/lib/library/web/useLibrary'
import {
  avalancheOffer,
  loadAvalancheRegions,
  offersAvalanche,
  withAvalancheDefault,
  type AvalancheRegion,
} from '@/lib/offlinePacks/avalancheOffer'
import { selectorShape } from '@/lib/offlinePacks/coverage'
import { CORRIDOR_BUFFERS, PACK_SOURCES, WEATHER_CREDIT } from '@/lib/offlinePacks/model'
import { avalancheView, validAvalancheSnapshot, validWeatherSnapshot, weatherView } from '@/lib/offlinePacks/snapshots'
import { packManager, type PacksState } from '@/lib/offlinePacks/web/packManager'
import { readPackFile } from '@/lib/offlinePacks/web/packIndex'
import {
  areaSelector,
  defaultPackName,
  packBadges,
  planWebPack,
  selectorLabel,
  type AreaMode,
  type PackRoute,
  type WebPackContents,
  type WebPackRecord,
  type WebSnapshot,
} from '@/lib/offlinePacks/webPacks'
import { cn } from '@/lib/utils'

const PACK_COLOUR = '#0f766e'

function when(iso: string) {
  const date = new Date(iso)
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('en-CA', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : iso
}

/** The clock, a minute at a time, so a forecast greys while the page stays open. */
function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

async function getJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return (await response.json()) as unknown
}

/**
 * Avalanche Canada's forecast regions with their valid-until, read once when the panel opens on a page that
 * offers the avalanche forecast: undefined while reading, null when they could not be read (which hides it).
 */
function useAvalancheRegions(wanted: boolean) {
  const [regions, setRegions] = useState<AvalancheRegion[] | null | undefined>()
  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    void loadAvalancheRegions(getJson, controller.signal).then((read) => {
      if (!controller.signal.aborted) setRegions(read)
    })
    return () => controller.abort()
  }, [wanted])
  return regions
}

function useOnline() {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify)
      window.addEventListener('offline', notify)
      return () => {
        window.removeEventListener('online', notify)
        window.removeEventListener('offline', notify)
      }
    },
    () => navigator.onLine,
    () => true,
  )
}

type LngLat = [number, number]

/** The download form: what area is chosen, and the pack outlined on the map. */
export interface PackForm {
  mode: AreaMode
  view: [number, number, number, number] | null
  /** Corners of the outline being drawn or drawn. */
  points: LngLat[]
  drawing: boolean
  route: PackRoute | null
  bufferMetres: number
  /** The pack whose outline the map shows. */
  shown: string | null
}

/**
 * The form as a small store of its own, so the view following the map and a drawing's clicks
 * re-render the panel and the map layer only, never the page that holds them.
 */
export interface OfflinePacksController {
  get: () => PackForm
  set: (next: Partial<PackForm>) => void
  subscribe: (listener: () => void) => () => void
}

function createPackForm(): OfflinePacksController {
  let form: PackForm = {
    mode: 'view',
    view: null,
    points: [],
    drawing: false,
    route: null,
    bufferMetres: 500,
    shown: null,
  }
  const listeners = new Set<() => void>()
  return {
    get: () => form,
    set(next) {
      form = { ...form, ...next }
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** The page's handle on the panel and the map layer. Stable: the page never re-renders through it. */
export function useOfflinePacks(): OfflinePacksController {
  const [form] = useState(createPackForm)
  return form
}

function useForm(packs: OfflinePacksController) {
  return useSyncExternalStore(packs.subscribe, packs.get, packs.get)
}

function usePacks(): PacksState {
  const manager = packManager()
  const state = useSyncExternalStore(manager.subscribe, manager.getState, manager.getState)
  useEffect(() => {
    // Reads only: a browser that never downloaded a pack gets no database or cache from this.
    if (manager.getState().records === null) void manager.load()
  }, [manager])
  return state
}

/** The area the form describes, kept while its inputs are the same (planning one walks its tiles). */
function useSelection(form: PackForm) {
  const { mode, view, route, bufferMetres } = form
  const drawn = form.drawing ? null : form.points
  return useMemo(
    () => areaSelector({ mode, view, drawn, route, bufferMetres }),
    [mode, view, drawn, route, bufferMetres],
  )
}

/**
 * Inside the `Map`: follows the view for "Map view", takes the clicks of an outline being drawn, and
 * outlines a drawn area, the route corridor being chosen and the pack picked in the list.
 */
export function OfflinePacksMapLayer({ packs }: { packs: OfflinePacksController }) {
  const { map, isLoaded } = useMap()
  const form = useForm(packs)
  const { records } = usePacks()
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => {
      const b = map.getBounds()
      packs.set({ view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] })
    }
    read()
    map.on('moveend', read)
    return () => {
      map.off('moveend', read)
    }
  }, [map, isLoaded, packs])
  const selector = useSelection(form)
  const shownRecord = records?.find((r) => r.pack.id === form.shown) ?? null
  const outlines = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = []
    const add = (id: string, colour: string, value: WebPackRecord['pack']['selector']) => {
      try {
        // A corridor is one capsule per segment: shaded without their outlines, which would cross
        // inside it, and drawn with its line instead.
        const corridor = value.kind === 'corridor' || value.kind === 'route'
        const geometry = selectorShape(value).polygon
        features.push({ type: 'Feature', properties: { id, colour, edge: corridor ? 0 : 2 }, geometry })
        if (corridor)
          features.push({
            type: 'Feature',
            properties: { id: `${id}-line`, colour, edge: 2 },
            geometry: { type: 'LineString', coordinates: value.line },
          })
      } catch {
        // An area with no size draws nothing.
      }
    }
    // The view itself needs no outline; a corridor or a finished drawing does.
    if (selector && form.mode !== 'view') add('selection', SKETCH_COLOR, selector)
    if (shownRecord) add(shownRecord.pack.id, PACK_COLOUR, shownRecord.pack.selector)
    return { type: 'FeatureCollection', features }
  }, [selector, form.mode, shownRecord])
  return (
    <>
      <MapGeoJsonLayer
        data={outlines}
        color={['get', 'colour']}
        fillOpacity={0.12}
        lineWidth={['get', 'edge']}
        lineOpacity={0.9}
      />
      {form.mode === 'draw' && form.drawing && (
        <MapSketchDraft
          shape="polygon"
          points={form.points}
          onAdd={(point) => packs.set({ points: [...packs.get().points, point] })}
          onFinish={() => packs.get().points.length >= 3 && packs.set({ drawing: false })}
          onRemoveLast={() => packs.set({ points: packs.get().points.slice(0, -1) })}
          testId="offline-pack-sketch"
        />
      )}
    </>
  )
}

const SNAPSHOT_ROWS: Record<WebSnapshot, { label: string; icon: typeof Sun; description: string }> = {
  weather: {
    label: 'Weather forecast',
    icon: Sun,
    description: 'Open-Meteo’s forecast for the area’s centre, dated. Old after 3 hours.',
  },
  avalanche: {
    label: 'Avalanche forecast',
    icon: Snowflake,
    description:
      'A dated copy of Avalanche Canada’s forecast for your own use in this browser, never shared; greyed once it expires.',
  },
}

/** Routes saved in the library, offered as corridors. */
function LibraryRouteOptions({ onRoutes }: { onRoutes: (routes: PackRoute[]) => void }) {
  const store = useMemo(() => webLibrary(), [])
  const { records } = useLibraryRecords(store)
  useEffect(() => {
    onRoutes(
      (records?.items ?? [])
        .filter((item) => !item.deleted && item.geometry?.type === 'LineString')
        .map((item) => ({
          id: item.id,
          name: item.title || (item.kind === 'track' ? 'Track' : 'Route'),
          line: (item.geometry as { coordinates: [number, number][] }).coordinates,
          library: true,
        })),
    )
  }, [records, onRoutes])
  return null
}

const routeKey = (r: PackRoute) => `${r.library ? 'library' : 'page'}:${r.id}`

function RoutePicker({
  packs,
  form,
  routes,
}: {
  packs: OfflinePacksController
  form: PackForm
  routes: readonly PackRoute[]
}) {
  const [saved, setSaved] = useState<PackRoute[]>([])
  const all = useMemo(() => [...routes, ...saved], [routes, saved])
  const key = routeKey
  const current = form.route ? key(form.route) : ''
  const { route } = form
  // A route the page no longer has (deleted from its plan) stops being the choice.
  useEffect(() => {
    if (route && !all.some((r) => routeKey(r) === routeKey(route))) packs.set({ route: null })
  }, [all, route, packs])
  return (
    <div className="space-y-2">
      <LibraryRouteOptions onRoutes={setSaved} />
      {all.length ? (
        <StyledSelect
          aria-label="Route"
          value={current}
          onChange={(event) => packs.set({ route: all.find((r) => key(r) === event.target.value) ?? null })}
        >
          <option value="">Choose a route…</option>
          {routes.length > 0 && (
            <optgroup label="On this page">
              {routes.map((r) => (
                <option key={key(r)} value={key(r)}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          )}
          {saved.length > 0 && (
            <optgroup label="Library">
              {saved.map((r) => (
                <option key={key(r)} value={key(r)}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          )}
        </StyledSelect>
      ) : (
        <p className="text-xs text-muted-foreground">
          No routes yet. Draw one on this page or save a route or track to the library.
        </p>
      )}
      <SegmentedControl
        label="Width each side of the route"
        size="sm"
        value={String(form.bufferMetres)}
        options={CORRIDOR_BUFFERS.map((m) => ({ value: String(m), label: m >= 1000 ? `${m / 1000} km` : `${m} m` }))}
        onChange={(value) => packs.set({ bufferMetres: Number(value) })}
      />
    </div>
  )
}

function DrawControls({ packs, form }: { packs: OfflinePacksController; form: PackForm }) {
  if (form.drawing)
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Click the map to add corners. Click the first corner or double-click to finish.
        </p>
        <div className="flex gap-2">
          <Button size="sm" disabled={form.points.length < 3} onClick={() => packs.set({ drawing: false })}>
            Finish
          </Button>
          <Button size="sm" variant="outline" onClick={() => packs.set({ drawing: false, points: [] })}>
            Cancel
          </Button>
        </div>
      </div>
    )
  const drawn = form.points.length >= 3
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">
        {drawn ? `An outline of ${form.points.length} corners.` : 'Draw the area’s outline on the map.'}
      </p>
      <Button size="sm" variant="outline" onClick={() => packs.set({ drawing: true, points: [] })}>
        {drawn ? 'Draw again' : 'Draw on map'}
      </Button>
    </div>
  )
}

function ProgressLine({ done, total, label }: { done: number; total: number; label: string }) {
  const share = total ? Math.min(1, done / total) : 0
  return (
    <div className="space-y-1">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
    </div>
  )
}

/** A pack's kept forecasts, read when opened: always with their dates, greyed when past. */
function PackConditions({ record, now }: { record: WebPackRecord; now: Date }) {
  const [files, setFiles] = useState<{ avalanche?: unknown; weather?: unknown } | null>(null)
  const generation = record.pack.generation
  useEffect(() => {
    let alive = true
    const read = async () => {
      const out: { avalanche?: unknown; weather?: unknown } = {}
      for (const r of record.pack.resources)
        if (r.source === 'avalanche' || r.source === 'weather')
          out[r.source] = await readPackFile(record.pack.id, r.file).catch(() => null)
      if (alive) setFiles(out)
    }
    void read()
    return () => {
      alive = false
    }
  }, [record.pack.id, record.pack.resources, generation])
  if (!files) return <p className="text-xs text-muted-foreground">Reading…</p>
  const weather = validWeatherSnapshot(files.weather) ? weatherView(files.weather, now, when) : null
  const avalanche = validAvalancheSnapshot(files.avalanche)
    ? avalancheView(files.avalanche, now, (iso) => when(iso))
    : []
  return (
    <div className="space-y-3 text-xs">
      {weather && (
        <div className={cn('space-y-1', weather.expired && 'text-muted-foreground')}>
          <p className="font-medium">Weather {weather.stale && <Badge tone="warning">Old forecast</Badge>}</p>
          <p className="text-muted-foreground">
            At {weather.then.at} on {weather.then.date}: {weather.then.temperature}, {weather.then.condition}. Fetched{' '}
            {weather.fetched}
          </p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {weather.days.map((day) => (
              <li key={day.date} className={cn(day.past && 'text-muted-foreground')}>
                {day.date}
                {day.past && ' (past)'}: {day.high} / {day.low}, {day.condition}, {day.precip}
              </li>
            ))}
          </ul>
          <a
            className="text-muted-foreground underline underline-offset-2"
            href={PACK_SOURCES.weather.licence}
            target="_blank"
            rel="noreferrer"
          >
            {WEATHER_CREDIT}
          </a>
        </div>
      )}
      {avalanche.map((product) => (
        <div key={product.title + product.issued} className="space-y-1">
          <p className="font-medium">{product.title}</p>
          <p className={cn(product.expired ? 'text-muted-foreground' : 'text-foreground')}>{product.status}</p>
          <ul className="space-y-0.5">
            {product.days.map((day) => (
              <li key={day.label + day.date} className="flex flex-wrap items-center gap-1">
                <span className="w-20 shrink-0">{day.label}</span>
                {day.bands.map((band) => (
                  <span key={band.band} className="inline-flex items-center gap-1">
                    <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: band.colour }} />
                    <span className="sr-only">{band.band}:</span>
                    {band.label}
                  </span>
                ))}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Avalanche Canada · a copy in this browser only: check{' '}
            <a
              className="underline underline-offset-2"
              href={product.url ?? 'https://avalanche.ca'}
              target="_blank"
              rel="noreferrer"
            >
              avalanche.ca
            </a>{' '}
            for the current forecast.
          </p>
        </div>
      ))}
      {!weather && !avalanche.length && <p className="text-muted-foreground">No forecast kept for this area.</p>}
    </div>
  )
}

function PackRow({
  record,
  state,
  packs,
  shown,
  online,
  now,
}: {
  record: WebPackRecord
  state: PacksState
  packs: OfflinePacksController
  shown: boolean
  online: boolean
  now: Date
}) {
  const manager = packManager()
  const id = record.pack.id
  const job = state.jobs[id]
  const gaps = state.gaps[id]
  const [open, setOpen] = useState(false)
  const running = job?.status === 'downloading'
  const snapshots = record.pack.resources.some((r) => r.kind === 'snapshot')
  const badges = packBadges(record, now, when, gaps)
  const broken = !!gaps && (gaps.tiles > 0 || gaps.files.length > 0)
  return (
    <li className="space-y-1.5 px-3 py-2.5" data-testid="offline-pack">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{record.pack.name}</p>
          <p className="text-xs text-muted-foreground">
            {selectorLabel(record.pack.selector)} · {formatBytes(record.bytes || (job?.bytes ?? 0))} ·{' '}
            {when(record.pack.createdAt)}
          </p>
        </div>
        <ConfirmRemoveButton
          label={`Remove ${record.pack.name}`}
          question={running ? 'Stop and remove this download?' : 'Remove this offline area?'}
          detail="Its tiles and forecasts are deleted from this browser. Tiles another area also holds stay."
          onConfirm={() => void manager.remove(id)}
        />
      </div>
      {badges.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {badges.map((badge) => (
            <Badge
              key={badge.source + badge.label}
              tone={badge.tone}
              className={cn('whitespace-normal', badge.expired && 'text-muted-foreground')}
              data-testid={`offline-pack-badge-${badge.source}`}
            >
              {badge.label}
            </Badge>
          ))}
        </div>
      )}
      {job && job.status !== 'ready' && (
        <div className="space-y-1">
          <ProgressLine done={job.done} total={job.total} label={`Downloading ${record.pack.name}`} />
          <p className="text-xs text-muted-foreground" role="status">
            {job.status === 'downloading'
              ? `${job.kind === 'refresh' ? 'Fetching forecasts' : 'Downloading'} · ${job.done.toLocaleString()} of ${job.total.toLocaleString()} · ${formatBytes(job.bytes)}`
              : job.status === 'paused'
                ? `Paused at ${job.done.toLocaleString()} of ${job.total.toLocaleString()}`
                : `Stopped: ${job.error}`}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {running ? (
          <Button size="xs" variant="outline" onClick={() => manager.pause(id)}>
            <Pause className="size-3.5" aria-hidden="true" />
            Pause
          </Button>
        ) : record.state === 'partial' || job?.status === 'failed' || job?.status === 'paused' ? (
          <Button size="xs" variant="outline" disabled={!online} onClick={() => manager.resume(id)}>
            <Play className="size-3.5" aria-hidden="true" />
            {job?.status === 'failed' ? 'Try again' : 'Resume'}
          </Button>
        ) : (
          <>
            {broken && (
              <Button size="xs" variant="outline" disabled={!online} onClick={() => manager.resume(id)}>
                <Wrench className="size-3.5" aria-hidden="true" />
                Repair
              </Button>
            )}
            {snapshots && (
              <Button size="xs" variant="outline" disabled={!online} onClick={() => manager.refresh(id)}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Refresh forecasts
              </Button>
            )}
          </>
        )}
        <Button size="xs" variant="ghost" aria-pressed={shown} onClick={() => packs.set({ shown: shown ? null : id })}>
          {shown ? 'Hide outline' : 'Show outline'}
        </Button>
        {snapshots && record.state === 'ready' && (
          <TextButton onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide forecasts' : 'Forecasts'}
          </TextButton>
        )}
      </div>
      {open && <PackConditions record={record} now={now} />}
    </li>
  )
}

export interface OfflinePacksPanelProps {
  packs: OfflinePacksController
  /** The page's own lines (a planned route), offered beside the library's. */
  routes?: readonly PackRoute[]
  /** The snapshots this page offers: the avalanche forecast only where the page shows it. */
  snapshots?: readonly WebSnapshot[]
  className?: string
}

const AREA_OPTIONS: { value: AreaMode; label: string }[] = [
  { value: 'view', label: 'Map view' },
  { value: 'draw', label: 'Draw' },
  { value: 'route', label: 'Route' },
]

/** The form and the list of packs, for a page's sidebar. */
export function OfflinePacksPanel({ packs, routes = [], snapshots = ['weather'], className }: OfflinePacksPanelProps) {
  const manager = packManager()
  const online = useOnline()
  const now = useMinute()
  const [contents, setContents] = useState<WebPackContents>(() => ({ weather: snapshots.includes('weather') }))
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const form = useForm(packs)
  const state = usePacks()
  const selector = useSelection(form)
  // The avalanche forecast is offered only where the area overlaps a region with a current forecast, and is then
  // on unless turned off; elsewhere, or when the regions cannot be read, it is hidden and left out.
  const regions = useAvalancheRegions(snapshots.includes('avalanche'))
  const offer = useMemo(() => {
    if (!regions || !selector) return null
    try {
      return avalancheOffer(regions, selector, now)
    } catch {
      return null
    }
  }, [regions, selector, now])
  const offered = offersAvalanche(offer)
  const settled = useMemo(() => withAvalancheDefault(contents, offer), [contents, offer])
  const plan = useMemo(() => {
    if (!selector) return null
    try {
      return planWebPack(selector, settled)
    } catch (cause) {
      return { problem: cause instanceof Error ? cause.message : String(cause) } as ReturnType<typeof planWebPack>
    }
  }, [selector, settled])
  const records = state.records
  const chooseMode = (mode: AreaMode) => packs.set({ mode, drawing: false })
  const start = async () => {
    if (!selector) return
    setStarting(true)
    setError('')
    try {
      const name = defaultPackName(selector)
      await manager.start(selector, settled, name)
      if (form.mode === 'draw') packs.set({ points: [] })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setStarting(false)
  }
  return (
    <div className={cn('space-y-3', className)} data-testid="offline-packs">
      <p className="text-xs text-muted-foreground">
        Keep an area’s terrain in this browser so the relief and the terrain layers draw with no network.
      </p>
      <SegmentedControl
        label="Area to download"
        size="sm"
        value={form.mode}
        options={AREA_OPTIONS}
        onChange={chooseMode}
      />
      {form.mode === 'view' && (
        <p className="text-xs text-muted-foreground">The area the map shows now. Move or zoom the map to change it.</p>
      )}
      {form.mode === 'draw' && <DrawControls packs={packs} form={form} />}
      {form.mode === 'route' && <RoutePicker packs={packs} form={form} routes={routes} />}

      <div className="space-y-1.5" role="group" aria-label="What to keep">
        <ToggleRow
          active
          disabled
          tone="teal"
          icon={Mountain}
          label="Elevation"
          description="Relief, slope, aspect and the other terrain layers are worked out from it."
        />
        {snapshots
          .filter((source) => source !== 'avalanche' || offered)
          .map((source) => {
            const row = SNAPSHOT_ROWS[source]
            return (
              <ToggleRow
                key={source}
                active={!!settled[source]}
                tone="teal"
                icon={row.icon}
                label={row.label}
                description={row.description}
                onClick={() => setContents((c) => ({ ...c, [source]: !settled[source] }))}
              />
            )
          })}
        <p className="text-2xs text-muted-foreground">
          The basemap is not downloaded: it draws offline only where you have viewed it, since its host’s terms do not
          cover downloading an area ahead.
        </p>
      </div>

      {plan && !plan.problem && (
        <p className="text-xs tabular-nums" data-testid="offline-pack-estimate">
          {plan.tileUrls.length.toLocaleString()} elevation tiles, zoom {plan.minZoom}–{plan.maxZoom} · about{' '}
          {formatBytes(plan.estimateBytes)}
        </p>
      )}
      {plan?.problem && <InlineAlert tone="warning">{plan.problem}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {state.notice && <InlineAlert tone="warning">{state.notice}</InlineAlert>}
      {state.error && <InlineAlert tone="error">{state.error}</InlineAlert>}
      <Button
        size="sm"
        className="w-full"
        disabled={!online || !plan || !!plan.problem || starting}
        onClick={() => void start()}
      >
        <CloudDownload className="size-4" aria-hidden="true" />
        {online ? 'Download area' : 'Offline: connect to download'}
      </Button>
      <p className="text-2xs text-muted-foreground">
        Downloads run while this page is open. Close it and the download waits; open the page again to resume. Remove
        areas here or under Offline and storage.
      </p>

      {records === null ? (
        <p className="text-xs text-muted-foreground">Reading saved areas…</p>
      ) : records.length > 0 ? (
        <ul className="divide-y rounded-md border border-border bg-card" aria-label="Offline areas">
          {records.map((record) => (
            <PackRow
              key={record.pack.id}
              record={record}
              state={state}
              packs={packs}
              shown={form.shown === record.pack.id}
              online={online}
              now={now}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}
