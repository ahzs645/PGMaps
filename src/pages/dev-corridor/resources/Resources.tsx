import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ChevronRight,
  CircleHelp,
  House,
  Layers3,
  Minus,
  Mountain,
  Pickaxe,
  Plus,
  Ruler,
  TreePine,
  Zap,
} from 'lucide-react'
import { CorridorHeader, CorridorViewMenu, CorridorWorkspace } from '../shell/CorridorShell'
import { diagramForPoint } from '../shell/handoff'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MapControlGroup, MapControlItem, MapControlStack } from '@/components/ui/map-control-button'
import { Map, MapMarker, MarkerContent, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapMenu } from '@/components/ui/map-essentials'
import { MapMeasurePanel, useMeasureKeys } from '@/components/ui/map-measure'
import { MapSketch, useMapSketch } from '@/components/ui/map-sketch'
import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { GalleryIdentifyControl } from '@/components/layer-gallery/LayerGalleryPanel'
import { RibbonPaneHost } from '@/components/interfaces/RibbonTaskPane'
import { useRegister } from './state/web'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import {
  annual,
  fireSeason,
  fireSizes,
  fmt,
  forestComparison,
  group,
  models,
  projectZoom,
  route,
  schedule,
  sitesFor,
  themes,
  topics,
  type Award,
  type Data,
  type Energy,
  type Fire,
  type FireView,
  type Grid,
  type Harvest,
  type Mine,
  type Mode,
  type Point,
  type River,
  type Site,
  type Solar,
  type Theme,
} from './model'
import { home, initialSurface, jump, Landscape, Marks, places, styles, tiltMap, type Surface } from './Scene'
import { Chapters, type Tour } from './Chapters'
import { peakGross, regionalStops, related } from './stops'
import { networkFor, shows, structures, type Network } from './network'
import { NetworkControls } from './NetworkControls'
import { GroundProfile, Timeline } from './Charts'
import { AwardProjection, Directory, Filter, Potential, Record as Detail, sourceFor, totals } from './Inventory'
import { Layers, useReferences } from './Layers'
import { Sources } from './Sources'
import { TurbineView } from './generation/TurbineView'
import { FireKey, FireSwitch, Perimeters, useWildfire } from './fire/Wildfire'
import { Bedrock, BedrockKey, BedrockRecord, useBedrock } from './geology/Bedrock'
import { rockId, rockPoint } from './geology/grid'
import { LossPanel, useLoss } from './loss/Overview'
import { asOf } from './fire/current'
import { perimeterSeries } from './fire/history'
import { corridorData } from '../corridorData'

const borderUrl = corridorData('resources/province.json')
const minesUrl = corridorData('resources/mines.json')
const harvestUrl = corridorData('resources/harvest.json')
const energyUrl = corridorData('resources/energy.json')
const riversUrl = corridorData('resources/rivers.json')
const futureUrl = corridorData('resources/future.json')
const solarUrl = corridorData('resources/solar.json')
const gridUrl = corridorData('resources/grid.json')
import './resources.css'

const SatelliteLoss = lazy(() => import('./SatelliteLoss'))
const navigation = [
  { value: 'mining', label: 'Mining', icon: Pickaxe },
  { value: 'forests', label: 'Forests', icon: TreePine },
  { value: 'energy', label: 'Energy', icon: Zap },
] as const
const discard = {
  network: null,
  scale: null,
  mode: null,
  fire: null,
  minHa: null,
  trail: null,
  feature: null,
  year: null,
  groups: null,
  yield: null,
  distance: null,
  passing: null,
  table: null,
  row: null,
}

function useRegisters(theme: Theme, mode: Mode, showGrid: boolean, fires: Fire[] | null) {
  const border = useRegister<Point[][]>(borderUrl)
  const mines = useRegister<Mine[]>(theme === 'mining' ? minesUrl : null)
  const harvest = useRegister<Harvest>(mode === 'harvest' ? harvestUrl : null)
  const energy = useRegister<Energy>(['stations', 'turbines', 'dams'].includes(mode) ? energyUrl : null)
  const rivers = useRegister<River[]>(mode === 'run-of-river' ? riversUrl : null)
  const future = useRegister<Award[]>(mode === 'future' ? futureUrl : null)
  const solar = useRegister<Solar[]>(mode === 'solar' ? solarUrl : null)
  const grid = useRegister<Grid>(theme === 'energy' && showGrid ? gridUrl : null)
  // An optional transmission or boundary layer can fail independently of the topic's records.
  const requests = [mines, harvest, solar, energy, rivers, future]
  const data = useMemo<Data>(
    () => ({
      mines: mines.data,
      harvest: harvest.data,
      fires,
      energy: energy.data,
      solar: solar.data,
      rivers: rivers.data,
      future: future.data,
    }),
    [mines.data, harvest.data, fires, energy.data, solar.data, rivers.data, future.data],
  )
  return {
    data,
    grid: grid.data,
    border: border.data,
    loading: requests.some((r) => r.loading && !r.data),
    missing: requests.some((r) => r.error && !r.data),
    failed: [...requests, grid, border].find((r) => r.error),
  }
}

function Explorer() {
  const [params, setParams] = useSearchParams()
  const { theme, mode, fireView, fireSize, from, to, year, yieldMin, distance, passing, selected } = route(params)
  const latest = useRef(setParams)
  useEffect(() => {
    latest.current = setParams
  }, [setParams])
  const update = useCallback(
    (patch: Record<string, string | null>, replace = true) => {
      const next = new URLSearchParams(window.location.search)
      // The new address can precede the next lazy view. A timer or map event
      // on this screen must not append its year or site to that destination.
      if (next.get('view') !== theme) return
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || !value) next.delete(key)
        else next.set(key, value)
      }
      latest.current(next, { replace })
    },
    [theme],
  )
  const [map, setMap] = useState<MapRef | null>(null)
  const [surface, setSurface] = useState(initialSurface)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [docked, setDocked] = useState(false)
  const [tool, setTool] = useState<'measure' | 'layers' | null>(null)
  const [help, setHelp] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [tour, setTour] = useState<Tour>(false)
  const phone = useMediaQuery('(max-width: 760px)')
  const main = useRef<HTMLElement>(null)
  const sidebar = useRef<HTMLDivElement>(null)
  const sketch = useMapSketch()
  const refs = useReferences(theme, tool === 'layers', map)
  const current = fireView === 'current'
  const season = fireView === 'season'
  const perimeters = fireView === 'perimeters'
  const previous = params.get('trail') !== '0'
  const hidden = params.get('groups')
  const omitted = useMemo(() => hidden?.split('|') ?? [], [hidden])
  const fire = useWildfire(mode === 'fires' ? fireView : null, year, fireSize, omitted)
  const {
    data,
    grid,
    border,
    loading: registerLoading,
    missing: registerMissing,
    failed: registerFailed,
  } = useRegisters(theme, mode, surface.grid, fire.incidents)
  const bedrock = useBedrock(mode === 'geology', selected, omitted)
  const loss = useLoss(mode === 'loss' && surface.sites, map, year)
  const loading = registerLoading || loss.loading || bedrock.loading || fire.loading
  const failed = registerFailed ?? loss.failed ?? bedrock.failed ?? fire.problem
  const unavailable = registerMissing || !!loss.failed || !!bedrock.failed || fire.missing
  const ready = !loading && !unavailable
  const full = useMemo(
    () => fire.sites ?? sitesFor(data, mode, year, yieldMin, distance),
    [fire.sites, data, mode, year, yieldMin, distance],
  )
  // The graph includes future steps. Its filters must remain available before
  // the later call is awarded, even though those markers are still hidden.
  const calls = useMemo(
    () => (mode === 'future' ? sitesFor(data, mode, to, yieldMin, distance) : null),
    [data, mode, to, yieldMin, distance],
  )
  const rows = useMemo(
    () =>
      !surface.sites
        ? []
        : full.filter(
            (r) => !omitted.includes(r.group) && (mode !== 'solar' || !passing || r.group === group('match').group),
          ),
    [full, omitted, mode, passing, surface.sites],
  )
  // Existing grid adds context to the plant inventory. Preserve that
  // inventory for every capacity sum, filter, table and tour.
  const network = surface.sites ? networkFor(mode, params.get('network')) : null
  const extra = useMemo(
    () =>
      network
        ? {
            turbines: shows(network, 'turbines')
              ? structures('turbines', sitesFor(data, 'turbines', year, yieldMin, distance))
              : [],
            dams: shows(network, 'dams') ? structures('dams', sitesFor(data, 'dams', year, yieldMin, distance)) : [],
          }
        : null,
    [data, network, year, yieldMin, distance],
  )
  const mapped = useMemo(() => (extra ? [...rows, ...extra.dams, ...extra.turbines] : rows), [rows, extra])
  const choice = selected ? mapped.find((r) => r.id === selected) : undefined
  const inventory = choice?.structure && extra ? extra[choice.structure] : rows
  const linked = useRegister<River[]>(
    mode === 'stations' && choice?.group === group('Hydroelectric').group ? riversUrl : null,
  )
  const turbines =
    (mode === 'turbines' && rows.length > 0) || extra?.turbines.length ? data.energy?.turbines : undefined
  const turbine = choice && turbines?.find((t) => t.name === choice.id)
  const award = selected && !choice ? calls?.find((r) => r.id === selected)?.award : null
  // Keep the selected sheet's full series visible when scrubbing before its first opening.
  const history = useMemo(
    () => (mode === 'harvest' && selected ? data.harvest?.cells.find(([name]) => name === selected)?.[2] : undefined),
    [data.harvest, mode, selected],
  )
  const series = useMemo(
    () =>
      perimeters ? perimeterSeries(fire.records, from, to, omitted) : annual(data, mode, from, to, history, omitted),
    [perimeters, fire.records, data, mode, from, to, history, omitted],
  )
  const peak = mode === 'harvest' && !history ? peakGross(series) : null
  const topic = topics[mode]
  const hasTimeline = (theme === 'forests' && !current && !season) || mode === 'future'
  const zoom =
    choice && perimeters
      ? Math.min(11, Math.max(6, 15.5 - Math.log2(Number(choice.value)) / 2))
      : choice
        ? projectZoom(choice, choice.structure ?? mode)
        : topic.zoom
  const chapters = useMemo(() => {
    if (theme === 'mining') return rows.filter((r) => models[r.id])
    if (mode === 'stations') return regionalStops(rows)
    if (mode === 'turbines') {
      const projects = new Set<string>()
      return rows.filter((r) => {
        const id = r.name.split(' · ')[0]
        if (projects.has(id)) return false
        projects.add(id)
        return true
      })
    }
    if (mode === 'solar')
      return rows
        .filter((r) => r.name === 'Prince George' || r.group === group('match').group)
        .sort((a, b) => Number(b.name === 'Prince George') - Number(a.name === 'Prince George'))
        .slice(0, 6)
    return rows.slice(0, 6)
  }, [theme, rows, mode])
  const stop = useCallback(() => {
    setPlaying(false)
    setTour(false)
  }, [])
  useEffect(() => {
    // Back/Forward bypass the topic buttons. Stop the old playhead before
    // another timer can replace the year or feature the visitor returned to.
    window.addEventListener('popstate', stop)
    return () => window.removeEventListener('popstate', stop)
  }, [stop])
  function leaveTool() {
    setTool(null)
    sketch.clear()
    refs.gallery.identify.setActive(false)
  }
  function change(patch: Partial<Surface>) {
    setSurface((prev) => ({ ...prev, ...patch }))
    if (patch.terrain !== undefined && map) tiltMap(map, patch.terrain)
    if (patch.sites === false) {
      stop()
      update({ feature: null, row: null })
    }
  }
  function switchTo(view: Theme, next?: Mode, feature?: string) {
    stop()
    showMap()
    leaveTool()
    change({ sites: true })
    // The address moves before the page redraws, so a year stepped just now is only there.
    const now = route(new URLSearchParams(window.location.search))
    if (view === 'forests' && next === now.mode) return
    update(
      { ...discard, view, mode: next ?? null, feature: feature ?? null, ...forestComparison(next, now.forestYear) },
      false,
    )
  }
  function switchNetwork(next: Network) {
    stop()
    const closed = choice?.structure && !shows(next, choice.structure)
    const sheet = params.get('table')
    update({
      network: next,
      ...(closed ? { feature: null, row: null } : {}),
      ...((sheet === 'dams' || sheet === 'turbines') && !shows(next, sheet) ? { table: 'inventory', row: null } : {}),
    })
    if (closed) jump(map, undefined, undefined, surface.terrain)
  }
  function switchFire(next: FireView, feature?: string) {
    stop()
    showMap()
    change({ sites: true })
    update(
      {
        fire: next === 'incidents' ? null : next,
        groups: null,
        year:
          next === 'season'
            ? String(fireSeason)
            : next === 'current' || season || (next === 'incidents' && year < 1950)
              ? null
              : String(year),
        ...(next === 'current' || next === 'season' ? { minHa: null } : {}),
        feature: feature ?? null,
        row: null,
      },
      false,
    )
    if (next === 'current' || next === 'season' || current || season) jump(map, undefined, undefined, surface.terrain)
  }
  function selectPerimeter(id: string, season: number) {
    stop()
    if (tool) leaveTool()
    showMap()
    update({ fire: 'perimeters', year: String(season), feature: id, row: null })
  }
  function showMap() {
    sidebar.current?.scrollTo({ top: 0 })
    main.current?.scrollTo({ top: 0 })
  }
  function choose(row: Site) {
    stop()
    showMap()
    if (tool) leaveTool()
    if (choice === row) jump(map, row.at, zoom, surface.terrain)
    else
      update({
        feature: row.id,
        row: null,
        ...(network && params.has('table') ? { table: row.structure ?? 'inventory' } : {}),
      })
  }
  function readBedrock(at: Point) {
    stop()
    showMap()
    if (tool) leaveTool()
    update({ feature: rockId(at), row: null })
  }
  function lossProvince(season = year) {
    stop()
    showMap()
    update({ scale: 'bc', year: String(season), feature: null, row: null })
    jump(map, undefined, undefined, surface.terrain)
  }
  function lossDetail() {
    if (!loss.centre) return
    stop()
    showMap()
    update({ scale: null, ...(year === 2000 ? { year: '2025' } : {}) })
    jump(map, loss.centre, 12, surface.terrain)
  }
  function back() {
    if (mode === 'loss') return lossProvince()
    stop()
    update({ feature: null, row: null })
    jump(map, undefined, undefined, surface.terrain)
  }
  function go(index: number) {
    stop()
    showMap()
    update({ feature: null, row: null, ...(mode === 'loss' ? { scale: null } : {}) })
    jump(map, places[index][1], mode === 'loss' ? 12 : 10, surface.terrain)
  }
  function toggleGroup(name: string) {
    stop()
    const groups = name ? (omitted.includes(name) ? omitted.filter((g) => g !== name) : [...omitted, name]) : []
    const selectedGroup = choice?.group ?? bedrock.group
    update({
      groups: groups.join('|'),
      row: null,
      ...(selectedGroup && groups.includes(selectedGroup) ? { feature: null } : {}),
    })
  }
  function openTool(next: 'layers' | 'measure') {
    stop()
    leaveTool()
    if (tool === next) return
    if (next === 'measure') sketch.start('line')
    setTool(next)
  }
  useMeasureKeys(sketch, { active: tool === 'measure' && !help, onClose: leaveTool })
  const changeYear = useCallback(
    (y: number) => {
      update({ year: String(y), row: null, ...(mode === 'fires' ? { feature: null } : {}) })
    },
    [mode, update],
  )
  const selectYear = (y: number) => {
    stop()
    changeYear(y)
  }
  const sources = useMemo(() => {
    if (mode === 'loss') return []
    const list = [sourceFor(mode, rows, fireView, fire.size)]
    if (extra?.turbines.length)
      list.push({ ...sourceFor('turbines', extra.turbines), id: 'turbines', label: 'Wind · 2025' })
    if (extra?.dams.length) list.push({ ...sourceFor('dams', extra.dams), id: 'dams', label: 'Dams · 2026' })
    return list
  }, [rows, mode, fireView, fire.size, extra])
  const table = useMapTable({
    sources,
    defaultSourceId: choice?.structure,
    inlineButton: true,
    selectedRowId: choice?.id ?? null,
    onSelectRow: choose,
    flyOnSelect: false,
    buttonText: null,
    buttonSize: 'sm',
  })
  const chosenLon = choice?.at[0],
    chosenLat = choice?.at[1]
  const tilted = useRef(surface.terrain)
  useEffect(() => {
    tilted.current = surface.terrain
  }, [surface.terrain])
  useEffect(() => {
    // Frame an overview only when entering a topic. Clearing a marker keeps a manual view.
    if (!map) return
    const initial = new URLSearchParams(window.location.search)
    const feature = initial.get('feature')
    const at = mode === 'geology' && rockPoint(feature)
    if (at) return jump(map, at, 8, tilted.current)
    if (feature) return
    // Keep the original local Prince George entry. The BC chapter is linkable
    // and displays the 2000 baseline without a native loss-year request.
    const local = mode === 'loss' && initial.get('scale') !== 'bc' && initial.get('year') !== '2000'
    jump(map, local ? places[0][1] : undefined, 12, tilted.current)
  }, [map, mode, phone])
  useEffect(() => {
    if (map && chosenLon !== undefined && chosenLat !== undefined)
      jump(map, [chosenLon, chosenLat], zoom, tilted.current)
  }, [map, chosenLon, chosenLat, zoom])
  useEffect(() => {
    if (!playing || !hasTimeline) return
    const tick = window.setTimeout(
      () => {
        if (document.hidden) {
          setPlaying(false)
          return
        }
        changeYear(year >= to ? from : year + 1)
        if (year === to - 1) setPlaying(false)
      },
      mode === 'future' ? 1400 : mode === 'loss' ? 1100 : 700,
    )
    return () => window.clearTimeout(tick)
  }, [playing, hasTimeline, year, from, to, mode, changeYear])
  useEffect(() => {
    if (!tour || !chapters.length) return
    const tick =
      tour === 'playing'
        ? window.setTimeout(() => {
            const next = chapters.findIndex((c) => c.id === selected) + 1
            if (document.hidden || next >= chapters.length) setTour(false)
            else update({ feature: chapters[next].id, row: null })
          }, 5400)
        : undefined
    const cancel = () => setTour(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) cancel()
    }
    map?.on('dragstart', cancel)
    window.addEventListener('keydown', escape)
    return () => {
      window.clearTimeout(tick)
      map?.off('dragstart', cancel)
      window.removeEventListener('keydown', escape)
    }
  }, [tour, chapters, map, selected, update])
  function visit(index: number, state: Tour) {
    const row = chapters[index]
    if (!row) return
    if (tool) leaveTool()
    showMap()
    setPlaying(false)
    if (choice === row) jump(map, row.at, zoom, surface.terrain)
    else update({ feature: row.id, row: null })
    setTour(state)
  }
  const mobileIdentify = phone && tool === 'layers' && refs.gallery.identify.active
  useEffect(() => {
    // A modal Layers pane would keep the map behind a touch-blocking backdrop.
    if (mobileIdentify) showMap()
  }, [mobileIdentify])
  const interactive = tool !== 'measure' && !refs.gallery.identify.active
  return (
    <main ref={main} className="rc" data-task-columns="" data-testid="resource-explorer">
      <CorridorHeader className="rc-nav">
        <CorridorViewMenu
          view={theme}
          linkFor={(view) => {
            if (view !== 'diagram') return
            if (turbine && choice)
              return (
                diagramForPoint(choice.at, choice.name, 500, surface.terrain) +
                '&turbine=' +
                turbine.hub +
                ',' +
                turbine.rotor
              )
            const at = choice?.at ?? (mode === 'geology' ? rockPoint(selected) : null)
            if (at)
              return diagramForPoint(
                at,
                choice?.name ?? 'Bedrock site',
                theme === 'mining' ? 1200 : 500,
                surface.terrain,
              )
          }}
        />
        <SegmentedControl
          value={theme}
          label="Resource view"
          options={navigation}
          onChange={(value) => switchTo(value)}
          fullWidth={false}
        />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Sources and help"
          title="Sources and help"
          onClick={() => {
            stop()
            setHelp(true)
          }}
        >
          <CircleHelp size={18} />
        </Button>
      </CorridorHeader>
      <div className="cv-body">
        <div className="cv-stage">
          <div className="cv-scene" data-testid="resource-scene">
            <Map
              ref={setMap}
              center={home}
              zoom={4}
              pitch={22}
              bearing={-9}
              minZoom={2}
              maxZoom={16}
              maxPitch={70}
              controls={null}
              styles={styles}
              showLoadingOverlay={false}
              renderWorldCopies={false}
              cooperativeGestures={phone}
              deferResize={table.deferResize}
            >
              <MapMenu />
              <MapScaleBar maxWidth={90} />
              <Landscape surface={surface} grid={grid} border={border} />
              {refs.layers}
              {mode === 'loss' && surface.sites && (
                <Suspense fallback={null}>
                  <SatelliteLoss loss={loss} year={year} interactive={interactive} />
                </Suspense>
              )}
              {mode === 'fires' && !current && !season && fire.archive.data && (
                <Perimeters
                  fire={fire}
                  year={year}
                  omitted={omitted}
                  previous={previous}
                  visible={surface.sites}
                  interactive={interactive}
                  selected={perimeters ? choice?.id : undefined}
                  pick={selectPerimeter}
                />
              )}
              {bedrock.grid && (
                <Bedrock
                  grid={bedrock.grid}
                  reading={bedrock.reading}
                  omitted={omitted}
                  visible={surface.sites}
                  interactive={interactive}
                  pick={readBedrock}
                />
              )}
              <Marks
                satellite={surface.base === 'satellite'}
                turbines={turbines}
                hidePoints={perimeters}
                year={year}
                playing={playing}
                rows={mapped}
                selected={choice}
                cells={data.harvest?.cells}
                mode={mode}
                labels={surface.labels}
                choose={choose}
                interactive={interactive}
              />
              <MapTableBridge table={table} />
              {tool === 'measure' && <MapSketch sketch={sketch} />}
              {tool === 'measure' &&
                surface.terrain &&
                sketch.state.mode === 'complete' &&
                sketch.state.shape === 'line' &&
                sketch.cursor && (
                  <MapMarker longitude={sketch.cursor[0]} latitude={sketch.cursor[1]}>
                    <MarkerContent className="pointer-events-none" />
                  </MapMarker>
                )}
            </Map>
            <div className="cv-heading">
              <span>
                British Columbia <ChevronRight size={11} />
                {topic.label}
              </span>
              <h1>{themes[theme].title}</h1>
              <p>
                {loading
                  ? 'Loading records…'
                  : unavailable
                    ? 'Records unavailable'
                    : !surface.sites
                      ? 'Resource layer hidden'
                      : (fire.totals?.heading ?? totals(mode, rows, fireView, fire.status.active.length))}
              </p>
              <small>
                {current
                  ? 'BCWS · ' + asOf(fire.status)
                  : season
                    ? 'BCWS · ' + fireSeason + ' so far · All sizes'
                    : perimeters
                      ? 'BCWS perimeters · 1917–2025'
                      : topic.date}
                {mode === 'fires' && !current && !season && ' · ' + fireSizes[fire.size]}
              </small>
              {extra && data.energy && (
                <small>
                  {[
                    extra.turbines.length && extra.turbines.length + ' turbines · 2025',
                    extra.dams.length && extra.dams.length + ' dams · 2026',
                  ]
                    .filter(Boolean)
                    .join('  /  ')}
                </small>
              )}
              {refs.current && <small>Current-season perimeters overlaid separately</small>}
            </div>
            <MapControlStack label="Map tools">
              <MapControlGroup>
                <MapControlItem label="Whole province" onClick={back}>
                  <House className="size-4" />
                </MapControlItem>
                <MapControlItem label="Zoom in" onClick={() => map?.zoomIn()}>
                  <Plus className="size-4" />
                </MapControlItem>
                <MapControlItem label="Zoom out" onClick={() => map?.zoomOut()}>
                  <Minus className="size-4" />
                </MapControlItem>
              </MapControlGroup>
              <MapControlGroup>
                <MapControlItem
                  label="3D terrain"
                  pressed={surface.terrain}
                  onClick={() => change({ terrain: !surface.terrain })}
                >
                  <Mountain className="size-4" />
                </MapControlItem>
                <MapControlItem label="Measure" pressed={tool === 'measure'} onClick={() => openTool('measure')}>
                  <Ruler className="size-4" />
                </MapControlItem>
                <MapControlItem label="Layers" pressed={tool === 'layers'} onClick={() => openTool('layers')}>
                  <Layers3 className="size-4" />
                </MapControlItem>
              </MapControlGroup>
              {table.button}
            </MapControlStack>
            <div className="cv-note">
              {failed ? (
                <div role="alert">
                  Some data could not load.{' '}
                  <Button variant="outline" size="xs" onClick={failed.retry}>
                    Retry
                  </Button>
                </div>
              ) : tool === 'measure' ? (
                <span>
                  {sketch.state.mode === 'drawing'
                    ? 'Measure · click points, double-click to finish'
                    : 'Measurement complete'}
                </span>
              ) : refs.gallery.identify.active ? (
                <span>Choose a point to read reference layers</span>
              ) : mode === 'loss' ? null : choice ? (
                <span>
                  {choice.name} · {choice.reading}
                </span>
              ) : null}
            </div>
          </div>
          {!hasTimeline && chapters.length > 0 && (
            <Chapters
              mode={mode}
              chapters={chapters}
              choice={choice}
              tour={tour}
              start={() =>
                visit(0, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'paused' : 'playing')
              }
              move={(index) => visit(index, 'paused')}
              change={setTour}
              choose={choose}
            />
          )}
          {hasTimeline && !unavailable && (
            <Timeline
              loading={loading}
              omitted={omitted}
              loss={loss.grid}
              series={loading || (mode === 'future' && !surface.sites) ? [] : series}
              mode={mode}
              perimeters={perimeters}
              fireSize={fire.size}
              sheet={history ? (selected ?? undefined) : undefined}
              year={year}
              from={from}
              to={to}
              onYear={selectYear}
              playing={playing}
              toggle={() => setPlaying((prev) => !prev)}
            />
          )}
        </div>
        <aside className="cv-side" aria-label="Resource controls">
          <div className="rc-slot" ref={setSlot} hidden={!docked} />
          <RibbonPaneHost.Provider value={{ slot, docked, onDockChange: setDocked }}>
            {tool === 'layers' && !mobileIdentify && (
              <Layers
                theme={theme}
                mode={mode}
                network={!!network}
                gallery={refs.gallery}
                surface={surface}
                change={change}
                onClose={leaveTool}
              />
            )}
          </RibbonPaneHost.Provider>
          {!docked && (
            <div ref={sidebar} className="cv-scroll" key={mode}>
              {mobileIdentify ? (
                <GalleryIdentifyControl identify={refs.gallery.identify} entries={refs.gallery.state.entries} />
              ) : tool === 'measure' ? (
                <>
                  <MapMeasurePanel sketch={sketch} onClose={leaveTool} />
                  <GroundProfile map={map} sketch={sketch} terrain={surface.terrain} />
                </>
              ) : (
                <>
                  <SegmentedControl
                    value={mode}
                    className={theme === 'energy' ? 'rc-energy-topics' : undefined}
                    options={themes[theme].modes.map((value) => ({ value, label: topics[value].label }))}
                    size="sm"
                    label="Resource topic"
                    onChange={(next) => switchTo(theme, next)}
                  />
                  {theme === 'energy' && (
                    <Button asChild variant="outline" size="field" className="text-primary">
                      <Link to="?view=screening&resource=wind&plan=1">
                        Open wind &amp; solar screening <ChevronRight size={14} />
                      </Link>
                    </Button>
                  )}
                  {mode === 'fires' && <FireSwitch view={fireView} change={switchFire} />}
                  {bedrock.reading && (
                    <BedrockRecord reading={bedrock.reading} close={() => update({ feature: null })} />
                  )}
                  {turbine && <TurbineView turbine={turbine} />}
                  {choice && (
                    <Detail
                      row={choice}
                      links={related(mode, choice, linked.data)}
                      open={(link) => switchTo(theme, link.mode, link.id)}
                      close={back}
                      recentre={() => jump(map, choice.at, zoom, surface.terrain)}
                      step={(delta) =>
                        choose(inventory[(inventory.indexOf(choice) + delta + inventory.length) % inventory.length])
                      }
                    />
                  )}
                  {linked.error && (
                    <p className="rc-muted" role="alert">
                      Agreement links unavailable.{' '}
                      <Button variant="link" size="xs" onClick={linked.retry}>
                        Retry
                      </Button>
                    </p>
                  )}
                  {mode === 'fires' ? (
                    <FireKey
                      view={fireView}
                      year={year}
                      fire={fire}
                      selected={choice}
                      compare={switchFire}
                      previous={previous}
                      toggle={() => update({ trail: previous ? '0' : null })}
                      resize={(size) => {
                        stop()
                        const hidden =
                          choice &&
                          (size === '100'
                            ? Number(choice.value) < 100
                            : size === 'over10' && Number(choice.value) <= 10)
                        update({ minHa: size === '100' ? null : size, row: null, ...(hidden ? { feature: null } : {}) })
                        if (hidden) jump(map, undefined, undefined, surface.terrain)
                      }}
                    />
                  ) : mode === 'loss' ? (
                    surface.sites && <LossPanel loss={loss} year={year} province={lossProvince} detail={lossDetail} />
                  ) : mode === 'geology' ? (
                    surface.sites && (
                      <BedrockKey
                        grid={bedrock.grid}
                        rows={full}
                        choice={choice}
                        omitted={omitted}
                        onToggle={toggleGroup}
                        onCentre={() => {
                          const centre = map?.getCenter()
                          if (centre) readBedrock([centre.lng, centre.lat])
                        }}
                      />
                    )
                  ) : mode === 'future' ? (
                    <p className="rc-muted">
                      Awards through March {year} appear at nearby communities. Circles grow at the earliest service
                      target. Select a shared marker again to cycle projects.
                    </p>
                  ) : (
                    <p className="rc-muted">{topic.note}</p>
                  )}
                  {peak && surface.sites && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="xs"
                        variant="outline"
                        title="Highest annual gross area in this register"
                        onClick={() => selectYear(peak.year)}
                      >
                        Peak gross · {peak.year}
                      </Button>
                      {rows.length > 0 && (
                        <Button
                          size="xs"
                          variant="outline"
                          title={'Highest cumulative gross area through ' + year}
                          onClick={() => choose(rows[0])}
                        >
                          Top sheet · {rows[0].name}
                        </Button>
                      )}
                    </div>
                  )}
                  {mode === 'future' && <AwardProjection rows={rows} period={series[year - from]} />}
                  {mode === 'turbines' && (
                    <p className="rc-muted">
                      Dots mark recorded locations. The map resizes symbols for legibility and hides overlapping ones.
                      Select a turbine for a 3D scale view.
                    </p>
                  )}
                  {mode === 'solar' && (
                    <Potential
                      yieldMin={yieldMin}
                      distance={distance}
                      passing={passing}
                      change={(key, value) => {
                        stop()
                        update({ [key]: value, row: null, feature: null })
                      }}
                    />
                  )}
                  {mode !== 'geology' && mode !== 'loss' && (
                    <Filter mode={mode} rows={calls ?? full} omitted={omitted} onToggle={toggleGroup} />
                  )}
                  {mode === 'stations' && surface.sites && data.energy && (
                    <NetworkControls
                      view={network}
                      inventory={data.energy}
                      grid={grid}
                      routes={surface.grid}
                      toggle={() => change({ grid: !surface.grid })}
                      select={switchNetwork}
                    />
                  )}
                  {(mode === 'run-of-river' || mode === 'future') && rows.length > 0 && (
                    <p className="rc-supply">
                      <strong>
                        {fmt(rows.reduce((sum, row) => sum + (row.river?.gwh ?? row.award?.gwh ?? 0), 0))} GWh/yr
                      </strong>
                      {mode === 'future' ? 'Estimated if all proceed' : 'Listed annual supply'}
                    </p>
                  )}
                  {mode === 'solar' && data.solar && (
                    <p>
                      {full.filter((r) => r.group === group('match').group).length} of {full.length} points meet both
                      limits.
                    </p>
                  )}
                  {grid && !network && (
                    <p className="rc-grid-total">
                      <i />
                      {fmt(grid.km)} km of mapped transmission lines
                    </p>
                  )}
                  <div className="rc-actions">
                    <Button variant="outline" size="field" onClick={() => openTool('layers')}>
                      <Layers3 size={14} />
                      Layers
                    </Button>
                    <Button
                      variant="ghost"
                      size="field"
                      onClick={() => {
                        stop()
                        setHelp(true)
                      }}
                    >
                      Sources &amp; limits
                    </Button>
                  </div>
                  {selected && !choice && !bedrock.reading && ready && (
                    <p role="status">
                      {award && year < schedule(award).awarded
                        ? 'The ' + award.call + ' call was awarded in FY' + schedule(award).awarded + '.'
                        : history && year < history[0][0]
                          ? selected + ' first records logging in ' + history[0][0] + '.'
                          : 'That record is outside the current map filters.'}{' '}
                      <Button variant="link" size="xs" onClick={back}>
                        Clear selection
                      </Button>
                    </p>
                  )}
                  {surface.sites ? (
                    ready && <Directory rows={mapped} selected={choice} mode={mode} choose={choose} go={go} />
                  ) : (
                    <Button variant="outline" onClick={() => change({ sites: true })}>
                      Show {topic.label}
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </aside>
      </div>
      {table.layout.bottomPane}
      {refs.dialog}
      {help && <Sources theme={theme} onClose={() => setHelp(false)} />}
    </main>
  )
}

export default function Resources() {
  // DevCorridor owns the registry above Suspense. Starting a second one here
  // would repeat in-flight register reads if React retries the initial render.
  return (
    <CorridorWorkspace>
      <Explorer />
    </CorridorWorkspace>
  )
}
