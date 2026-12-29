import { ArrowLeft, Check, CloudDownload, Footprints, MapPin, Navigation, Pencil, Redo2, Undo2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { MapSketchDraft, MapSketchLayers, useMapSketch } from '@/components/ui/map-sketch'
import { InlineAlert } from '@/components/ui/map-panels'
import { SharePrivacyControl } from '@/components/ui/share-privacy'
import { useSavedMapStyles } from '@/components/map/savedMapStyles'
import { useOnline } from '@/lib/offline/useOnline'
import { formatBytes } from '@/lib/format'
import {
  itemLabel,
  MAX_TITLE_LENGTH,
  MAX_NOTES_LENGTH,
  type LibraryContent,
  type LibraryItem,
  type LibraryRecords,
} from '@/lib/library/model'
import type { LibraryStore } from '@/lib/library/store'
import { itemStats } from '@/lib/library/stats'
import {
  chosenShape,
  isViewpoint,
  restrictedReturn,
  returnRoute,
  ALL_TRAILS,
  TRAIL_FILTERS,
  TRAIL_ROW_LIMIT,
  TRAIL_SHAPES,
  TRAIL_PLACE_METRES,
  trailRows,
  trailShapeTags,
  trailCoverage,
  trailPlaces,
  trailSummary,
  VIEWPOINT,
} from '@/lib/library/trailItems'
import {
  draftLength,
  draftLimit,
  draftSeed,
  draftTrail,
  parseTrailPoint,
  pointLabel,
  setDraftPoint,
  type DraftKind,
} from '@/lib/library/trailDraft'
import { TrailEditor } from '@/lib/library/hooks/TrailEditor'
import { WebHikeTools, ui } from './library-hike-tools'
import { HikeBrowser } from './library-hikes'
import { streetsSize, useTripStreets } from '@/lib/trips/web/useTripStreets'
import { trailMapKey } from '@/lib/trips/web/tripStore'
import { ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import type { LngLat } from '@/lib/routeTools/geometry'
import type { MapLibraryItem } from './map-library-layer'

type Run = (job: () => Promise<string | void>) => Promise<void>

/** Keep pointer movement in MapSketchDraft, away from the saved rows and the map table. */
export function useTrailWorkspace(
  shown: MapLibraryItem[],
  focus: (items: MapLibraryItem[]) => void,
  bounds: () => Promise<number[] | undefined>,
) {
  const [expanded, setExpanded] = useState(false)
  const sketch = useMapSketch()
  const [kind, setKind] = useState<DraftKind>('Path')
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [original, setOriginal] = useState<LibraryContent>()
  const [position, setPosition] = useState('')
  const [number, setNumber] = useState('')
  const [requested, setRequested] = useState<string | null>(null)
  const online = useOnline()
  const lines = shown.filter((i) => i.geometry?.type === 'LineString')
  const route = lines.length === 1 && !lines[0].id.startsWith('preview-') ? lines[0] : null
  const [locating, setLocating] = useState(false)
  const key = route ? trailMapKey(route.id) : null
  const offline = useTripStreets(key)
  const saved = key && (!online || requested === key) ? offline.streets : undefined
  const styles = useSavedMapStyles(saved?.map, saved?.overview)
  const draft = useMemo(
    () => draftTrail(kind, sketch.state.points, name, notes, original),
    [kind, sketch.state.points, name, notes, original],
  )
  function start(next: DraftKind, source?: LibraryContent) {
    const seed = draftSeed(source)
    setKind(source ? seed.kind : next)
    setOriginal(source)
    setName(seed.name)
    setNotes(seed.notes)
    setNumber('')
    setPosition('')
    sketch.start(next === 'Loop' ? 'polygon' : 'line', seed.points)
  }
  return {
    sketch,
    focus,
    expanded,
    setExpanded,
    bounds,
    locating,
    setLocating,
    kind,
    setKind,
    name,
    setName,
    original,
    notes,
    setNotes,
    number,
    setNumber,
    position,
    setPosition,
    draft,
    start,
    active: sketch.state.mode !== 'idle',
    offline,
    styles,
    online,
    key,
    showSaved: !!saved,
    setSaved: (on: boolean) => setRequested(on ? key : null),
  }
}
type Workspace = ReturnType<typeof useTrailWorkspace>

export function TrailDrawing({ tools }: { tools: Workspace }) {
  const { sketch, kind, draft } = tools
  const { points, mode } = sketch.state
  if (mode === 'idle' || tools.locating) return null
  if (mode === 'complete' || (kind === VIEWPOINT && points.length)) {
    const line: LngLat[] =
      draft?.geometry?.type === 'LineString' ? draft.geometry.coordinates.map(([x, y]) => [x, y]) : points
    return (
      <MapSketchLayers
        mode="complete"
        shape="line"
        points={line}
        cursor={null}
        onAdd={sketch.add}
        onFinish={sketch.finish}
        onCursor={sketch.setCursor}
        labelLimit={40}
        testId="trail-sketch"
      />
    )
  }
  return (
    <MapSketchDraft
      shape={kind === 'Loop' ? 'polygon' : 'line'}
      points={points}
      onAdd={sketch.add}
      onRemoveLast={sketch.undo}
      labelLimit={40}
      onFinish={sketch.finish}
      testId="trail-sketch"
    />
  )
}

function OfflineTrail({ tools, item, run }: { tools: Workspace; item: LibraryItem; run: Run }) {
  const { offline, key, online, showSaved, setSaved } = tools
  const { streets, progress, error, busy } = offline
  const points = useMemo(() => trailCoverage(item), [item])
  if (!key || key !== trailMapKey(item.id)) return null
  return (
    <div className="space-y-2 border-t border-border pt-2 text-xs">
      {progress ? (
        <div className="flex items-center justify-between">
          Saving map · {progress.done} of {progress.total}
          <Button size="xs" variant="ghost" onClick={offline.cancel}>
            Cancel
          </Button>
        </div>
      ) : streets ? (
        <>
          <p>Offline map saved · {formatBytes(streetsSize(streets))}</p>
          <div className="flex gap-2">
            <Button size="xs" variant="outline" disabled={!online} onClick={() => setSaved(!showSaved)}>
              {showSaved ? 'Use online map' : 'Open offline map'}
            </Button>
            <ConfirmRemoveButton
              label="Remove offline map"
              question="Remove the offline map?"
              detail="Your trail stays in the library."
              confirmLabel="Remove"
              onConfirm={() =>
                void run(async () => {
                  await offline.remove(key)
                  setSaved(false)
                  return 'Removed the offline map.'
                })
              }
            />
          </div>
        </>
      ) : points.length ? (
        <Button
          variant="outline"
          size="xs"
          disabled={busy || !online || streets === undefined}
          onClick={() => void offline.downloadPoints({ id: key, name: itemLabel(item) }, points)}
        >
          <CloudDownload />
          Save map for offline
        </Button>
      ) : (
        <p>Choose a trail up to 120 km for an offline map.</p>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <p className="text-2xs text-muted-foreground">Streets along the route, up to 40 MB. {ONLINE_STYLE_CREDIT}.</p>
    </div>
  )
}

export interface TrailBrowserProps {
  imports: ReactNode
  tools: Workspace
  records: LibraryRecords
  store: LibraryStore
  run: Run
  busy: boolean
  preview: (items: LibraryContent[], name: string) => void
  show: (items: LibraryItem[], name: string) => void
  exportGpx: (items: LibraryItem[], name: string) => void
}

export function TrailBrowser({
  imports,
  tools,
  records,
  store,
  run,
  busy,
  show,
  preview,
  exportGpx,
}: TrailBrowserProps) {
  const [discover, setDiscover] = useState(false)
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<string>(ALL_TRAILS)
  const [selected, select] = useState<string | null>(null)
  const { kind, name, draft, sketch } = tools
  const { points, mode } = sketch.state
  const item = records.items.find((i) => !i.deleted && i.id === selected)
  const rows = useMemo(() => trailRows(records.items, text, filter), [records.items, text, filter])
  const places = useMemo(
    () => (item?.geometry?.type === 'LineString' ? trailPlaces(item, records) : []),
    [item, records],
  )
  const retrace = useMemo(() => (item ? returnRoute(item) : undefined), [item])
  function open(row: LibraryItem) {
    const nearby = row.geometry?.type === 'LineString' ? trailPlaces(row, records) : []
    select(row.id)
    tools.setExpanded(true)
    show([row, ...nearby], itemLabel(row))
  }
  function locate() {
    void run(async () => {
      if (!navigator.geolocation) throw Error('Location is unavailable. Pick the point on the map.')
      tools.setLocating(true)
      const position = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(
          resolve,
          () => reject(Error('Location unavailable. Pick the point on the map.')),
          { enableHighAccuracy: true, timeout: 10000 },
        ),
      ).finally(() => tools.setLocating(false))
      const point: LngLat = [position.coords.longitude, position.coords.latitude]
      sketch.add(point)
      tools.focus([
        { id: 'preview-location', kind: 'waypoint', title: name, geometry: { type: 'Point', coordinates: point } },
      ])
    })
  }
  function edit(source: LibraryContent) {
    setDiscover(false)
    select(null)
    tools.focus([{ ...source, id: 'preview-edit' }])
    preview([], '')
    tools.start('Path', source)
  }
  if (tools.active) {
    const point = kind === VIEWPOINT
    const length = draftLength(draft)
    const max = draftLimit(kind)
    const coords = parseTrailPoint(tools.position)
    const updated = coords ? setDraftPoint(kind, points, coords, tools.number) : points
    const selectedPoint = points[Number(tools.number) - 1]
    return (
      <form
        className="space-y-2.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!draft || !name.trim() || busy) return
          void run(async () => {
            const [saved] = await store.save([draft], { dedupe: !tools.original })
            sketch.clear()
            setText('')
            setFilter(ALL_TRAILS)
            open(saved.item)
            return saved.existing ? 'Already saved in your library.' : 'Saved ' + itemLabel(saved.item) + '.'
          })
        }}
      >
        <div className="flex items-center justify-between">
          <strong className="text-sm">{tools.original ? 'Edit a copy' : point ? 'New viewpoint' : 'New trail'}</strong>
          <Button type="button" variant="ghost" size="xs" onClick={sketch.clear} disabled={busy}>
            Cancel
          </Button>
        </div>
        <input
          className={FORM_INPUT_CLASS}
          placeholder={point ? 'Viewpoint name' : 'Trail name'}
          aria-label={point ? 'Viewpoint name' : 'Trail name'}
          maxLength={MAX_TITLE_LENGTH}
          value={name}
          onChange={(e) => tools.setName(e.target.value)}
        />
        <textarea
          className={FORM_INPUT_CLASS}
          rows={2}
          placeholder="Notes (optional)"
          aria-label="Trail notes"
          maxLength={MAX_NOTES_LENGTH}
          value={tools.notes}
          onChange={(e) => tools.setNotes(e.target.value)}
        />
        {!point && (
          <StyledSelect
            aria-label="Draw as"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as DraftKind
              tools.setKind(next)
              sketch.start(next === 'Loop' ? 'polygon' : 'line', points)
            }}
          >
            <option value="Path">Path</option>
            <option value="Loop">Loop</option>
            <option value="Out and back">Out and back</option>
          </StyledSelect>
        )}
        <p className="text-xs text-muted-foreground">
          {point
            ? 'Pick a point or use your location. Viewpoints within ' +
              TRAIL_PLACE_METRES +
              ' m of a trail appear with it.'
            : kind === 'Loop'
              ? 'Pick at least three points. Saving joins the last point to the first.'
              : kind === 'Out and back'
                ? 'Draw the outward path. Saving retraces every point back to the start.'
                : 'Pick two or more points on the map. Double-click to finish.'}
        </p>
        {!point && <p className="text-xs font-medium">Not on a mapped trail · straight segments</p>}
        <details className="space-y-1.5 text-xs">
          <summary className="cursor-pointer font-medium">Enter coordinates or adjust points</summary>
          {!point && points.length > 0 && (
            <>
              <input
                className={FORM_INPUT_CLASS}
                inputMode="numeric"
                placeholder="Point number (blank to append)"
                aria-label="Point number"
                value={tools.number}
                onChange={(e) => tools.setNumber(e.target.value)}
              />
              {tools.number && (
                <p>
                  {selectedPoint ? pointLabel(selectedPoint) : 'Enter a point number from 1 to ' + points.length + '.'}
                </p>
              )}
            </>
          )}
          <input
            className={FORM_INPUT_CLASS}
            placeholder="Latitude, longitude"
            aria-label="Latitude, longitude"
            value={tools.position}
            onChange={(e) => tools.setPosition(e.target.value)}
          />
          {tools.position && !coords && <p role="alert">Use decimal degrees, e.g. 53.91, -122.75.</p>}
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy || updated === points}
              onClick={() => {
                sketch.start(kind === 'Loop' ? 'polygon' : 'line', updated)
                if (coords)
                  tools.focus([
                    {
                      id: 'preview-manual',
                      title: name,
                      kind: 'waypoint',
                      geometry: { type: 'Point', coordinates: coords },
                    },
                  ])
                tools.setPosition('')
                tools.setNumber('')
              }}
            >
              {(point && points.length) || tools.number ? 'Replace point' : 'Add point'}
            </Button>
            {!point && points.length >= 2 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => sketch.start(kind === 'Loop' ? 'polygon' : 'line', [...points].reverse())}
              >
                Reverse path
              </Button>
            )}
          </div>
        </details>
        {point && !points.length && (
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={locate}>
            <Navigation />
            {tools.locating ? 'Finding location…' : 'Use my location'}
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Button type="button" size="xs" variant="outline" disabled={busy || !sketch.canUndo} onClick={sketch.undo}>
            <Undo2 />
            Undo
          </Button>
          <Button type="button" size="xs" variant="outline" disabled={busy || !sketch.canRedo} onClick={sketch.redo}>
            <Redo2 />
            Redo
          </Button>
          {point ? (
            points[0] &&
            points[0]
              .slice()
              .reverse()
              .map((v) => v.toFixed(5))
              .join(', ')
          ) : (
            <span>
              {points.length} points {length !== null && ' · ' + (length / 1000).toFixed(2) + ' km'}
            </span>
          )}
        </div>
        {points.length > max && <InlineAlert tone="error">Use at most {max} points for this trail.</InlineAlert>}
        <div className="flex gap-1.5">
          {!point && mode === 'drawing' && (
            <Button type="button" variant="outline" size="sm" disabled={!draft} onClick={sketch.finish}>
              Finish drawing
            </Button>
          )}
          <Button type="submit" size="sm" disabled={!draft || !name.trim() || busy}>
            <Check />
            {point ? 'Save viewpoint' : 'Save trail'}
          </Button>
        </div>
        {!point && points.length >= 2 && (
          <TrailEditor
            ui={ui}
            store={store}
            points={points}
            kind={kind}
            name={name}
            notes={tools.notes}
            original={tools.original}
            number={tools.number}
            run={run}
            change={(next) => {
              tools.setNumber('')
              sketch.start(kind === 'Loop' ? 'polygon' : 'line', next)
            }}
          />
        )}
      </form>
    )
  }
  if (discover)
    return (
      <HikeBrowser
        tools={tools}
        preview={preview}
        run={run}
        store={store}
        busy={busy}
        edit={edit}
        back={() => {
          setDiscover(false)
          preview([], '')
        }}
        saved={(items, title) => {
          setDiscover(false)
          setFilter(ALL_TRAILS)
          setText('')
          select(items.filter((i) => i.kind === 'route').length === 1 ? items[0].id : null)
          show(items, title)
        }}
      />
    )
  if (item) {
    const summary = trailSummary(item)
    const stats = itemStats(item)
    const name = itemLabel(item)
    return (
      <div className="space-y-3">
        <Button size="xs" variant="ghost" onClick={() => select(null)}>
          <ArrowLeft />
          All trails
        </Button>
        <div>
          <h3 className="text-sm font-semibold">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {summary?.text ?? VIEWPOINT}
            {stats?.gainMetres != null ? ' · ' + Math.round(stats.gainMetres) + ' m climb' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" variant="outline" onClick={() => exportGpx([item], name)}>
            Export GPX
          </Button>
          {!!places.length && (
            <Button size="xs" variant="outline" onClick={() => exportGpx([item, ...places], name)}>
              Export with {places.length} {places.length === 1 ? 'place' : 'places'}
            </Button>
          )}
        </div>
        {stats && (
          <WebHikeTools
            key={item.id}
            item={item}
            stats={stats}
            store={store}
            run={run}
            records={records}
            streets={!!tools.offline.streets && tools.key === trailMapKey(item.id)}
          />
        )}
        {item.notes && <p className="whitespace-pre-wrap text-xs">{item.notes}</p>}
        {item.source?.attribution && <p className="text-2xs text-muted-foreground">{item.source.attribution}</p>}
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" onClick={() => open(item)}>
            Show on map
          </Button>
          <Button size="xs" variant="outline" disabled={!!restrictedReturn(item)} onClick={() => edit(item)}>
            Edit a copy
          </Button>
          {summary && (
            <Button size="xs" variant="outline" onClick={() => tools.start(VIEWPOINT)}>
              <MapPin />
              Add viewpoint
            </Button>
          )}
        </div>
        {summary && (
          <>
            <StyledSelect
              aria-label="Trail type"
              disabled={!!restrictedReturn(item)}
              value={chosenShape(item.tags) ?? ''}
              onChange={(e) => {
                const value = e.target.value
                void run(async () => {
                  await store.update(item.id, { tags: trailShapeTags(item.tags, value) })
                  return 'Updated the label. The path is unchanged.'
                })
              }}
            >
              <option value="">Estimate from line</option>
              {TRAIL_SHAPES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </StyledSelect>
            {retrace && summary.shape === 'Point to point' && (
              <Button
                variant="outline"
                size="xs"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const [saved] = await store.save([retrace], { dedupe: true })
                    setFilter(ALL_TRAILS)
                    setText('')
                    open(saved.item)
                    return saved.existing
                      ? 'This return route is already saved.'
                      : 'Saved a separate route retracing the path.'
                  })
                }
              >
                Save out-and-back copy
              </Button>
            )}
            {places.length > 0 && (
              <div>
                <p className="text-xs font-medium">Places along the trail · {places.length}</p>
                {places.map((place, i) => (
                  <button
                    type="button"
                    key={place.id + '-' + i}
                    className="flex w-full items-center gap-2 rounded-md py-1.5 text-left text-xs hover:bg-accent"
                    onClick={() => tools.focus([place])}
                  >
                    <MapPin className="size-3.5 shrink-0" />
                    {itemLabel(place)}
                    {item.trail?.stops && (
                      <span className="ml-auto text-muted-foreground">{place.notes.split(' from the start')[0]}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <OfflineTrail tools={tools} item={item} run={run} />
          </>
        )}
        <SharePrivacyControl />
      </div>
    )
  }
  return (
    <div className="space-y-2.5">
      <Button
        className="w-full"
        size="sm"
        onClick={() => {
          tools.setExpanded(true)
          setDiscover(true)
        }}
      >
        <Footprints />
        Discover BC hikes
      </Button>
      {imports}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => tools.start('Path')}>
          <Pencil />
          Draw trail
        </Button>
        <Button size="sm" variant="outline" onClick={() => tools.start(VIEWPOINT)}>
          <MapPin />
          Add viewpoint
        </Button>
      </div>
      <input
        type="search"
        className={FORM_INPUT_CLASS}
        aria-label="Search trails and viewpoints"
        placeholder="Search trails and viewpoints"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <StyledSelect aria-label="Filter trails" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {TRAIL_FILTERS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </StyledSelect>
        <span className="whitespace-nowrap text-xs text-muted-foreground">{rows.length} saved</span>
      </div>
      <p className="text-2xs text-muted-foreground">
        Trail type is estimated unless you set it. Distances follow the saved line.
      </p>
      {rows.length === 0 ? (
        <p className="py-2 text-xs">
          {text || filter !== ALL_TRAILS
            ? 'No matches. Try another filter.'
            : 'Discover a BC hike, draw a trail or import a GPX file or PGMaps list.'}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.slice(0, TRAIL_ROW_LIMIT).map(({ item: row, detail: description }) => (
            <li key={row.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-accent"
                onClick={() => open(row)}
              >
                {isViewpoint(row) ? <MapPin className="size-4 shrink-0" /> : <Footprints className="size-4 shrink-0" />}
                <span className="min-w-0">
                  <span className="block break-words text-xs font-medium">{itemLabel(row)}</span>
                  <span className="block text-2xs text-muted-foreground">{description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length > TRAIL_ROW_LIMIT && (
        <p className="text-2xs">First {TRAIL_ROW_LIMIT} shown. Search to narrow the list.</p>
      )}
    </div>
  )
}
