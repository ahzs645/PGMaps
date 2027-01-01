import { useEffect, useEffectEvent, useMemo, useReducer, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CloudSun, X } from 'lucide-react'
import { CorridorWorkspace } from '../shell/CorridorShell'
import { cityToDiagram } from '../diagram/links'
import { useAtomMount } from '@effect/atom-react'
import { cssPictureColour, usePictureLight } from '@/lib/theme/picture'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useRead } from '@/lib/state/web/hooks'
import { IDLE_SKETCH, sketchReducer } from '@/lib/geo/mapSketch'
import { PictureScaleBar } from '@/components/ui/map-scale-bar'
import { Button } from '@/components/ui/button'
import { CityReadings } from './live/CityReadings'
import { cityReadingAtom } from './state/liveReadings'
import { citySceneRead } from './state/scene'
import years from './parcel-years.json?url&no-inline'
import { CityLayers, CompactNetworkKey } from './CityLayers'
import { usePermitLayer } from './PermitLayer'
import { useConnections } from './connections/useConnections'
import { useStopTimes } from './StopTimes'
import { ROUTE_COLOUR } from './tripLine'
import { AgeDock, subjectFor, type YearSubject } from './Years'
import { CurrentSun, ProfileDock, SunDock, type Tool } from './Dock'
import { type CameraAction, type Panel, PresentationBar, TopBar, Viewpoint, ToolBar } from './Navigation'
import { usePresentation } from './usePresentation'
import { Sources, FindPlace, Inspect } from './Inspect'
import { useScene } from './useScene'
import { useCityVR } from './xr/web'
import { sharedView, startFrom, itemFrom } from './position'
import { useBuildingArchive } from './history/state/web'
import { CompareDock } from './CompareDock'
import { areaHa, focusOf, isShown, itemTitle, selectedLayer } from './features'
import {
  daylight,
  fromGeo,
  home,
  mappedNetworks,
  presetPose,
  sectionOf,
  toGeo,
  type CityLayer,
  type Relief,
  type Selection,
} from './cityModel'
import type { CityData, XY } from './sceneData'
import { corridorData } from '../corridorData'
import { city, terrain } from './source'

const completions = corridorData('city-8km/completions/completed.json')
const amenities = corridorData('city-8km/amenities/places.json')
const fixtures = corridorData('city-8km/fixtures/surface.json')
import './city.css'

const destinations = [
  ['City Hall', 'The civic centre sits just north of Connaught Hill.'],
  ['Wood Innovation and Design Centre', 'Compare the recorded height with the neighbouring blocks.'],
  ['University Hospital', 'Inspect the large healthcare footprints west of downtown.'],
  ['Railway & Forestry Museum', 'Follow the rail lines towards the river.'],
  ['Lheidli T’enneh Memorial Park', 'Look along the Fraser at the edge of downtown.'],
] as const

function useLocalTime() {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    let timer: number | undefined
    const update = () => {
      window.clearTimeout(timer)
      if (document.hidden) return
      const time = Date.now()
      tick(time)
      // Refresh the local minute, service day and scheduled departures together.
      timer = window.setTimeout(update, 60_000 - (time % 60_000))
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return now
}

function City({ data: base, grid, query }: { data: CityData; grid: Relief; query: URLSearchParams }) {
  const [start] = useState(() => startFrom(base, query))
  const hasYears = useMemo(() => base.buildings.some((b) => b.year !== null), [base])
  const [view, change] = useState(start.view)
  const [missingTimeline, dismissTimeline] = useState(() => {
    if (
      start.view.installed !== null ||
      start.view.completed !== null ||
      start.view.colourYears ||
      start.view.split !== null
    )
      return ''
    if (query.has('completed') && start.view.completed === null)
      return 'This permit completion year is unavailable. The scene shows the current inventory.'
    if (query.has('installed') && start.view.installed === null)
      return 'This installation year is unavailable. The scene shows the current inventory.'
    if ((query.has('built') || query.get('colour') === 'year') && !start.view.colourYears)
      return 'Parcel years are unavailable for this link. The scene shows the current inventory.'
    return ''
  })
  const presentation = usePresentation(query.get('poster') === '1')
  const { active: poster, orbit } = presentation
  const archive = useBuildingArchive(view.split !== null, base)
  const data = useMemo(() => (archive.data ? { ...base, archive: archive.data.buildings } : base), [base, archive.data])
  const initialArchive = start.view.split !== null && query.get('pick')?.startsWith('odb3-')
  const [action, select] = useState<Selection | null | undefined>(initialArchive ? undefined : start.selection)
  const selection = action === undefined ? itemFrom(data, query.get('pick')) : action
  const [tool, setTool] = useState<Tool>(
    view.installed !== null || view.completed !== null || view.colourYears
      ? 'age'
      : view.split !== null
        ? 'compare'
        : 'sun',
  )
  const lastInstallation = useMemo(() => Math.max(...base.mains.map((m) => m.year ?? 0)), [base])
  const [beforeYears, setBeforeYears] = useState(view.mode)
  const [layers, showLayers] = useState(true)
  const [live, showLive] = useState(true)
  const [sheet, setSheet] = useState<Panel | null>(selection || initialArchive ? 'record' : null)
  const [sketch, dispatch] = useReducer(sketchReducer, IDLE_SKETCH)
  const [focus, setFocus] = useState<CityLayer | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [stop, setStop] = useState<number | null>(null)
  const [dialog, setDialog] = useState<'sources' | 'search' | null>(null)
  const compact = useMediaQuery('(max-width: 980px), (max-height: 560px)')
  const now = useLocalTime()
  const day = useMemo(() => daylight(now, data.origin), [now, data.origin])
  const { actual } = day
  const preview = useMemo(() => (view.minute === null ? null : day.preview(view.minute)), [day, view.minute])
  const light = preview ?? actual
  const selected = selection && isShown(data, view, selection) ? selection : null
  const profile = useMemo(() => sectionOf(grid, sketch.points), [grid, sketch.points])
  const section = useMemo(
    () => (profile ? profile.points.map((p) => p.at) : sketch.points.map((p) => fromGeo(p, data.origin))),
    [profile, sketch.points, data.origin],
  )
  const spot =
    profile && cursor !== null
      ? profile.points.reduce((a, b) => (Math.abs(a.x - cursor) < Math.abs(b.x - cursor) ? a : b)).at
      : null
  const measuring = tool === 'profile' && !poster
  const mappingPermits = view.completed === null ? view.shown.permits : view.shown.completions
  const report = usePermitLayer(data, mappingPermits, view.completed)
  const permits = report.sites
  const connections = useConnections(data, view)
  const times = useStopTimes(selected?.kind === 'places' ? data.places[selected.index] : undefined, now)
  const trip = times?.paths ?? null
  const paper = usePictureLight()
  const drawing = useMemo(
    () => ({
      current: data,
      view,
      light,
      paper,
      selected,
      focus,
      measuring,
      section,
      cursor: spot,
      permits,
      orbit,
      trip,
      connections: connections.lines,
    }),
    [paper, data, view, light, selected, focus, measuring, section, spot, permits, orbit, trip, connections.lines],
  )
  const tour = useMemo(
    () =>
      destinations.flatMap(([name, note]) => {
        const i = data.buildings.findIndex((b) => b.name.split(' · ')[0] === name)
        const j = data.places.findIndex((p) => p.name === name)
        if (i < 0 && j < 0) return []
        const item: Selection = i >= 0 ? { kind: 'buildings', index: i } : { kind: 'places', index: j }
        return [{ name, note, item }]
      }),
    [data],
  )
  function choose(next: Tool, subject: YearSubject = hasYears ? 'parcels' : 'mains') {
    dismissTimeline('')
    const installations = next === 'age' && subject === 'mains'
    const completed =
      next === 'age' && subject === 'permits' && data.completions?.records.length
        ? Math.max(...data.completions.records.map((r) => r.year))
        : null
    const buildings = (next === 'age' && !installations) || next === 'compare'
    const returning = tool === 'age' || tool === 'compare'
    if ((installations || buildings) && !returning) setBeforeYears(view.mode)
    const previous =
      returning && view.mode === (view.installed === null ? 'surface' : 'overview') ? beforeYears : view.mode
    if (next === 'compare' || selection?.kind === 'archive' || (initialArchive && action === undefined)) select(null)
    setSheet(null)
    setCursor(null)
    setFocus(null)
    setTool(next)
    setStop(null)
    if (next === 'profile') {
      select(null)
      dispatch({ type: 'start', shape: 'line' })
    } else dispatch({ type: 'clear' })
    change((v) => ({
      ...v,
      mode: installations ? 'overview' : buildings ? 'surface' : previous,
      through: null,
      installed: installations ? lastInstallation : null,
      split: next === 'compare' ? 50 : null,
      colourYears: next === 'age' && subject === 'parcels',
      completed,
      shown: {
        ...v.shown,
        completions: completed !== null,
        ...(buildings ? { buildings: true } : {}),
        ...(installations && !mappedNetworks(data.mains).some((key) => v.shown[key])
          ? { water: true, transmission: true, otherWater: true, sanitary: true, storm: true }
          : {}),
      },
    }))
  }
  function pick(item: Selection | null, at: XY, pin: boolean) {
    if (!poster && compact && sheet && sheet !== 'record') {
      setSheet(null)
      return
    }
    if (measuring) {
      setCursor(null)
      if (sketch.mode === 'complete') dispatch({ type: 'start', shape: 'line' })
      if (
        sketch.points.length === 1 &&
        Math.hypot(...fromGeo(sketch.points[0], data.origin).map((v, i) => v - at[i])) < 1
      )
        return
      dispatch({ type: 'add', point: toGeo(at, data.origin) })
      if (sketch.points.length === 1) dispatch({ type: 'finish' })
      return
    }
    if (pin) change((v) => ({ ...v, locked: at }))
    select(item)
    setSheet(item ? 'record' : null)
    setStop(null)
  }
  const { scene, canvas, tip, labels, scale, heading, host, version, error, retry } = useScene(
    base,
    grid,
    start,
    drawing,
    pick,
    !poster && compact && sheet === 'record' && !!selected,
  )
  const vr = useCityVR(scene, view.split !== null)
  function present() {
    if (vr.status === 'active' || vr.status === 'starting' || vr.status === 'ending') return
    setFocus(null)
    presentation.toggle()
  }
  function move(action: CameraAction) {
    presentation.pause()
    const from = scene.current?.pose() ?? home
    if (action === 'home') {
      change((v) => ({ ...v, locked: null }))
      select(null)
      setSheet(null)
      setStop(null)
    }
    const to =
      action === 'turn'
        ? { ...from, bearing: (from.bearing + 15) % 360 }
        : action === 'north'
          ? { ...from, bearing: 0 }
          : action === 'in' || action === 'out'
            ? { ...from, distance: from.distance * (action === 'in' ? 0.68 : 1 / 0.68) }
            : presetPose(action, from)
    scene.current?.travel(to)
  }
  function fly(item: Selection, step: number | null = null) {
    if (measuring || !isShown(data, view, item) || (step !== null && (tool === 'compare' || view.installed !== null)))
      choose('sun')
    const layer = selectedLayer(data, item)
    const at = focusOf(data, item)
    const stem = item.kind === 'addresses' ? permits.find((site) => site.index === item.index)?.height : undefined
    change((v) => ({
      ...v,
      shown: stem === undefined ? { ...v.shown, [layer]: true } : v.shown,
      split:
        v.split === null
          ? null
          : item.kind === 'archive'
            ? Math.max(55, v.split)
            : item.kind === 'buildings'
              ? Math.min(45, v.split)
              : v.split,
      locked: item.kind === 'main' ? at : null,
      mode: item.kind === 'main' ? 'lens' : step !== null || item.kind === 'flood' ? 'surface' : v.mode,
    }))
    select(item)
    setStop(step)
    setFocus(null)
    setSheet(step !== null ? null : 'record')
    scene.current?.travel({
      at,
      bearing: step === null ? 335 : [337, 223, 101, 287, 159][step],
      pitch: item.kind === 'flood' ? 18 : step === null ? 56 : 67,
      distance:
        item.kind === 'flood'
          ? Math.min(5400, Math.max(700, Math.sqrt(areaHa(data.flood[item.index].rings)) * 235))
          : step === null
            ? Math.max(375, (stem ?? 0) * 6.8 + 20)
            : 560,
    })
  }
  function visit(index: number) {
    const i = (index + tour.length) % tour.length
    fly(tour[i].item, i)
  }
  function closeItem() {
    select(null)
    setSheet(null)
    setStop(null)
  }
  function togglePin() {
    const point = scene.current?.lens() ?? start.lens ?? start.camera.at
    change((v) => ({ ...v, locked: v.locked ? null : point }))
    // A selected utility holds the cutaway still. Releasing it must restore pointer tracking.
    if (view.locked && selected?.kind === 'main') {
      select(null)
      setSheet((p) => (p === 'record' ? null : p))
    }
  }
  const open = (p: Panel) => (compact ? sheet === p : p === 'layers' ? layers : p === 'current' ? live : !!selected)
  function toggle(p: Panel) {
    setFocus(null)
    if (compact) setSheet((s) => (s === p ? null : p))
    else if (p === 'current') showLive(!live)
    else if (p === 'layers') showLayers(!layers)
  }
  function share() {
    const u = new URL(window.location.href)
    const camera = scene.current?.pose() ?? start.camera
    u.search = sharedView(data, camera, view, selected, scene.current?.lens() ?? start.lens).toString()
    if (poster) u.searchParams.set('poster', '1')
    return u.toString()
  }
  const key = useEffectEvent((e: KeyboardEvent) => {
    const target = e.target
    const shortcut = e.key.toLowerCase()
    if (
      dialog ||
      e.defaultPrevented ||
      e.isComposing ||
      e.altKey ||
      (target instanceof Element &&
        (target.closest('input,textarea,select,[role="dialog"],[contenteditable="true"]') ||
          (target.closest('[role="slider"]') && !['escape', 'f', 'p'].includes(shortcut))))
    )
      return
    if (e.key === '/' || (shortcut === 'k' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault()
      if (poster) presentation.toggle()
      setDialog('search')
      return
    }
    if (e.metaKey || e.ctrlKey) return
    switch (shortcut) {
      case 'f':
        if (!e.repeat) present()
        break
      case 'h':
        move('home')
        break
      case 't':
        move('top')
        break
      case 'p':
        if (view.mode === 'lens' && !e.repeat) togglePin()
        break
      case '+':
      case '=':
        move('in')
        break
      case '-':
        move('out')
        break
      case 'escape':
        if (poster) presentation.toggle()
        else if (compact && sheet) setSheet(null)
        else if (stop !== null || selected) closeItem()
        else if (tool !== 'sun') choose('sun')
        else change((v) => ({ ...v, locked: null }))
    }
  })
  useEffect(() => {
    const handle = (e: KeyboardEvent) => key(e)
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [])
  return (
    <main className="city" data-view={view.mode} data-tool={tool} data-compact={compact} data-poster={poster}>
      <TopBar
        diagram={() =>
          cityToDiagram(
            selected ? focusOf(data, selected) : (view.locked ?? scene.current?.pose().at ?? start.camera.at),
            view.radius,
            light.day,
            light.minute,
          )
        }
        vr={vr}
        preview={preview?.clock}
        anchor={presentation.menu}
        present={present}
        find={() => setDialog('search')}
        tour={() => visit(0)}
        share={share}
        sources={() => setDialog('sources')}
      />
      <div className="city-stage" ref={host}>
        {['denied', 'failed', 'active', 'ended'].includes(vr.status) ? (
          <CityNotice key={vr.status} message={vr.message} label="Dismiss headset message" />
        ) : missingTimeline ? (
          <CityNotice key="timeline" message={missingTimeline} label="Dismiss timeline message" />
        ) : null}
        <canvas
          ref={canvas}
          key={version}
          onPointerDown={presentation.pause}
          onWheel={presentation.pause}
          aria-label="Prince George in 3D. Drag to move, Shift and drag to turn, scroll to zoom. Use search to find a place."
        />
        <div className="city-labels" ref={labels} aria-hidden="true" />
        {compact && !poster && !sheet && !selected && !error && <CompactNetworkKey data={data} view={view} />}
        {data.archive && view.shown.buildings && view.split !== null && view.split > 0 && view.split < 100 && (
          <div className="city-divider" aria-hidden="true" style={{ left: view.split + '%' }} />
        )}
        <div className="city-tip city-panel" ref={tip} hidden />
        <PictureScaleBar ref={scale} className="city-scale" />
        {poster && (
          <PresentationBar mode={presentation} preview={preview?.clock} step={() => move('turn')} share={share} />
        )}
        {error && (
          <div className="city-failed city-panel" role="alert">
            <h2>The 3D view needs WebGL 2</h2>
            <p>Try again or enable hardware acceleration. Search and current readings remain available.</p>
            <Button variant="outline" size="sm" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {open('layers') && (
          <aside className="city-layers city-panel" aria-label="Layers" id="city-layers" tabIndex={-1}>
            <CityLayers
              data={data}
              report={report}
              connections={connections.rows}
              visitAddress={(index) => fly({ kind: 'addresses', index })}
              view={view}
              change={change}
              togglePin={togglePin}
              focus={setFocus}
              close={() => toggle('layers')}
            />
          </aside>
        )}
        <div className="city-right">
          {selected && open('record') && (
            <aside aria-label="Selected feature" className="city-selected city-panel">
              <Inspect
                data={data}
                now={now}
                item={selected}
                permits={permits}
                times={times}
                reveal={compact ? () => setSheet(null) : undefined}
                close={closeItem}
                go={() => fly(selected)}
              />
            </aside>
          )}
          <aside
            aria-label="Current conditions"
            hidden={!open('current')}
            className="city-conditions city-panel"
            id="city-current"
            tabIndex={-1}
          >
            <header className="city-panel-title">
              <CloudSun size={16} />
              <h2>Current conditions</h2>
              <time dateTime={actual.day + 'T' + actual.clock}>{actual.clock}</time>
              <Button
                variant="ghost"
                size="icon-xs"
                touchSize="sm"
                onClick={() => toggle('current')}
                aria-label="Close current conditions"
              >
                <X size={15} />
              </Button>
            </header>
            <CurrentSun actual={actual} preview={preview} />
            <CityReadings
              permitAction={
                <Button
                  size="xs"
                  variant="secondary"
                  className="mt-1"
                  onClick={() => {
                    if (view.completed !== null) choose('sun')
                    change((v) => ({
                      ...v,
                      shown: { ...v.shown, permits: view.completed !== null || !v.shown.permits },
                    }))
                    if (compact) setSheet(null)
                  }}
                >
                  {view.shown.permits && view.completed === null ? 'Hide permits' : 'Map permits'}
                </Button>
              }
            />
          </aside>
        </div>
        {stop !== null && (
          <section className="city-tour city-panel" aria-label="City tour">
            <div className="city-miniheading">
              <span>
                {stop + 1} / {tour.length}
              </span>
              <h2>{tour[stop].name}</h2>
              <Button variant="ghost" size="icon-xs" aria-label="Previous stop" onClick={() => visit(stop - 1)}>
                <ArrowLeft size={15} />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="Next stop" onClick={() => visit(stop + 1)}>
                <ArrowRight size={15} />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="End tour" onClick={closeItem}>
                <X size={14} />
              </Button>
            </div>
            <p>{tour[stop].note}</p>
          </section>
        )}
        {compact && selected && !sheet && stop === null && (
          <Button size="xs" variant="secondary" className="city-show-record" onClick={() => setSheet('record')}>
            <span className="truncate">{itemTitle(data, selected)}</span>
            {times?.active && (
              <span className="shrink-0" style={{ color: cssPictureColour(ROUTE_COLOUR) }}>
                Route {times.active.route}
              </span>
            )}
          </Button>
        )}
        <Viewpoint move={move} heading={heading} />
        {!poster && (
          <div className="city-bottom">
            <div className="city-dock city-panel">
              {tool === 'sun' ? (
                <SunDock light={light} preview={!!preview} change={change} />
              ) : tool === 'age' ? (
                <AgeDock
                  key={subjectFor(view)}
                  data={data}
                  view={view}
                  change={change}
                  hasYears={hasYears}
                  showAddress={
                    view.completed !== null && permits.length
                      ? () => {
                          const i =
                            selected?.kind === 'addresses' ? permits.findIndex((s) => s.index === selected.index) : -1
                          const next = permits[(i + 1) % permits.length]
                          fly({ kind: 'addresses', index: next.index })
                        }
                      : undefined
                  }
                  switchInventory={(subject) => choose('age', subject)}
                  close={() => choose('sun')}
                />
              ) : tool === 'compare' ? (
                <CompareDock data={data} read={archive} view={view} change={change} close={() => choose('sun')} />
              ) : (
                <ProfileDock
                  profile={profile}
                  sketch={sketch}
                  dispatch={dispatch}
                  close={() => choose('sun')}
                  cursor={cursor}
                  onCursor={setCursor}
                />
              )}
            </div>
            <ToolBar tool={tool} choose={choose} open={open} change={toggle} hasYears={hasYears} />
          </div>
        )}
        <button
          className="city-credit"
          onClick={() => {
            presentation.pause()
            setDialog('sources')
          }}
        >
          City of Prince George{hasYears && ' · BC Assessment'} · AWS Terrain Tiles
        </button>
      </div>
      {dialog === 'search' && <FindPlace data={data} close={() => setDialog(null)} go={fly} />}
      {dialog === 'sources' && <Sources data={data} close={() => setDialog(null)} />}
    </main>
  )
}

function CityNotice({ message, label }: { message: string; label: string }) {
  const [hidden, dismiss] = useState(false)
  return hidden ? null : (
    <div className="city-vr-notice city-panel" role="status">
      {message}
      <Button variant="ghost" size="icon-xs" aria-label={label} onClick={() => dismiss(true)}>
        <X size={14} />
      </Button>
    </div>
  )
}

function Load() {
  const [query] = useSearchParams()
  // Start the independent reads while the city sheets download. The rows use the very same registry
  // entries, so no feed has to compete with the initial WebGL upload or be requested twice.
  useAtomMount(cityReadingAtom('weather'))
  useAtomMount(cityReadingAtom('air'))
  useAtomMount(cityReadingAtom('permits'))
  useAtomMount(cityReadingAtom('fires'))
  useAtomMount(cityReadingAtom('quakes'))
  const { data, error, retry } = useRead(citySceneRead({ city, terrain, amenities, fixtures, years, completions }))
  if (data) return <City key={query.toString()} {...data} query={query} />
  return (
    <main className="city-loading">
      {error ? (
        <div role="alert">
          <h1>Couldn’t load Prince George</h1>
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : (
        <p role="status">Loading Prince George…</p>
      )}
      <Link to="/dev/corridor">Back to the corridor</Link>
    </main>
  )
}
export default function LiveCity() {
  return (
    <CorridorWorkspace className="h-full">
      <Load />
    </CorridorWorkspace>
  )
}
