import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Bell,
  Box,
  Building2,
  ChevronDown,
  CircleHelp,
  Clock3,
  CloudSun,
  Columns3,
  Ellipsis,
  Layers3,
  List,
  Map as MapIcon,
  MessageSquare,
  Mountain,
  NotebookPen,
  PanelRightClose,
  PanelRightOpen,
  Plane,
  Search,
  TreePine,
  TriangleAlert,
} from 'lucide-react'
import { CorridorHeader, CorridorWorkspace } from '../shell/CorridorShell'
import { corridorLink, type CorridorView } from '../shell/views'
import { diagramForReplay } from './diagramLink'
import { HorizonTimeline } from '@pgmaps/geo-toolkit/ui/horizon-timeline'
import { forecastTrust } from '@pgmaps/geo-toolkit/calculations/watch'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SearchPalette } from '@/components/ui/search-palette'
import { type MapRef } from '@/components/ui/map'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { isApplePlatform } from '@/lib/platform'
import { AskPage } from './AskPage'
import { GroundPanel } from './GroundPanel'
import { DigsDialog } from './DigsDialog'
import { LogPage } from './LogPage'
import { MissionDialog } from './MissionDialog'
import { MissionsPage } from './MissionsPage'
import { ChangesCard, ChangesChip, ChangesSpoken, useChanges } from './ChangesCard'
import { clock, conditionNames, inHours, levelColors, type TwinCondition, isDrill, phone } from './model'
import { AssetPanel, byRisk, ConditionPanel, crossings, OverviewPanel, SpanCards, isPressing } from './Overview'
import { ConditionIcon, Dot, Sources, Drill } from './parts'
import { RiskPage } from './RiskPage'
import { SessionPage } from './SessionPage'
import { SimulateDock } from './SimulateDock'
import { SimulatePanel } from './SimulatePanel'
import { PipePanel } from './PipePanel'
import { StretchPanel } from './StretchPanel'
import { TowerPanel } from './TowerPanel'
import { PlannedWork } from './PlannedWork'
import { TwinProvider, useTwin, type PageId } from './store'
import { TwinMap } from './TwinMap'
import { useTwinData } from './useTwinData'
import { VegetationPanel } from './VegetationPanel'
import { WeatherPanel, windWords } from './WeatherPanel'
import './twin.css'

const rail: { id: PageId; label: string; icon: typeof Box }[] = [
  { id: 'control', label: 'Mission control', icon: Box },
  { id: 'risk', label: 'Risk', icon: TriangleAlert },
  { id: 'missions', label: 'Missions', icon: Plane },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'ask', label: 'Ask the twin', icon: MessageSquare },
  { id: 'log', label: 'Shift log', icon: NotebookPen },
  { id: 'ground', label: 'Ground', icon: Mountain },
  { id: 'vegetation', label: 'Vegetation and wildfire', icon: TreePine },
]
/** The pages with a tab of their own on a phone. The rest are under More. */
const tabs: PageId[] = ['control', 'risk', 'missions', 'weather']
const mapPages: PageId[] = ['control', 'weather', 'ground', 'vegetation']
const explorers = [
  {
    view: 'city',
    title: 'Live city',
    detail: 'Prince George',
    words: 'digital twin downtown buildings permits water air quality',
  },
  {
    view: 'diagram',
    title: 'Site diagram',
    detail: 'Sun, shadows and wind',
    words: 'architecture style solar path presentation board 3D studio',
  },
  { view: 'mining', title: 'BC mining', detail: 'Mines and geology', words: 'smelters exploration minerals' },
  { view: 'forests', title: 'BC forests', detail: 'Harvest, fires and loss', words: 'tree cover wildfire replanting' },
  { view: 'energy', title: 'BC energy', detail: 'Plants, dams and lines', words: 'power turbines electricity solar' },
  { view: 'screening', title: 'Wind & solar', detail: 'Site screening', words: 'wind and solar panel resource slope' },
  { view: 'tabletop', title: 'Tabletop models', detail: '3D and AR', words: 'augmented reality scale terrain' },
  { view: 'prince-george', title: 'Transmission lines', detail: 'Inspect spans', words: 'line views prince george' },
] as const
const studies = [
  { view: 'mcbride', title: 'McBride transmission line', detail: 'Line study' },
  { view: 'lidar', title: 'LiDAR spans', detail: 'Line study' },
  { view: 'fire', title: 'Fire history', detail: 'Line study' },
] as const

const explorerLink = (view: CorridorView, state: ReturnType<typeof useTwin>) =>
  view === 'diagram' ? diagramForReplay(state) : corridorLink(view)

function Shell() {
  const state = useTwin()
  const {
    site,
    asset,
    tower,
    pipe,
    stretch,
    condition,
    page,
    simulating,
    go,
    time,
    setTime,
    playing,
    setPlaying,
    live,
    outlook,
    twin,
    conditions,
    dialog,
    setDialog,
    decisionOf,
  } = state
  const compact = useMediaQuery(phone)
  const [panel, setPanel] = useState(true)
  const [sheet, setSheet] = useState(
    () =>
      !simulating &&
      Boolean(tower || pipe || stretch || condition || asset || ['weather', 'ground', 'vegetation'].includes(page)),
  )
  // On a phone: the sheet pulled up over the whole map.
  const [tall, setTall] = useState(false)
  const flat = useMediaQuery('(max-width: 960px) and (max-height: 500px)')
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<string | null>(null)
  const [asList, setAsList] = useState(false)
  const [map, setMap] = useState<MapRef | null>(null)
  // Held as state: the timeline comes and goes with the pages, and each one has to be measured.
  const [bottom, setBottom] = useState<HTMLDivElement | null>(null)
  const { height: dockHeight } = useElementSize(bottom)
  const onMap = mapPages.includes(page)
  // Direct links to a full page need no background WebGL scene. Keep the camera once it has been seen.
  const [visitedMap, setVisitedMap] = useState(onMap)
  if (onMap && !visitedMap) setVisitedMap(true)
  const showPanel = onMap && (compact ? sheet : panel)

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearching(true)
      }
      if (event.key === 'Escape' && !event.defaultPrevented && !dialog && !document.querySelector('[role="dialog"]')) {
        if (simulating) go({ mode: null })
        else if (tower) go({ tower: null, line: tower.line.id })
        else if (pipe) go({ pipe: null })
        else if (stretch) go({ stretch: null, line: stretch.line.id })
        else if (condition && page === 'control') go({ condition: null, site: site.id })
        else if (asset && page === 'control') go({ asset: null, site: site.id })
      }
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  }, [dialog, simulating, tower, pipe, stretch, condition, asset, site.id, page, go])

  // On a phone the panel is a sheet: choosing something on the map opens it.
  const opened = tower
    ? tower.line.id
    : pipe
      ? pipe.line.id
      : stretch
        ? `part-${stretch.line.id}`
        : (condition?.id ?? asset?.id ?? '')
  const [last, setLast] = useState(opened)
  if (last !== opened) {
    setLast(opened)
    setTall(false)
    if (opened) setSheet(true)
  }
  // Simulating is watched on the map, so the sheet gets out of its way.
  const [wasSimulating, setWasSimulating] = useState(simulating)
  if (wasSimulating !== simulating) {
    setWasSimulating(simulating)
    setSheet(!simulating && Boolean(opened))
  }

  const lives = useMemo(() => site.conditions.map((item) => live(item)).sort(byRisk), [site, live])
  const marks = useMemo(() => crossings(site, live), [site, live])
  const worstLast = useMemo(
    () => [...marks].sort((a, b) => Number(a.level === 'high') - Number(b.level === 'high')),
    [marks],
  )
  const ahead = marks.find((mark) => mark.time > time + 0.01)
  const segments = useMemo(
    () => [
      { from: -24, to: 0, share: 2, label: 'Past 24 h' },
      { from: 0, to: Math.min(48, site.end - 12), share: 4.4, label: 'Next 48 h, hourly' },
      { from: Math.min(48, site.end - 12), to: site.end, share: 2.6, label: `To ${Math.round(site.end / 24)} days` },
    ],
    [site],
  )
  const bars = useMemo(
    () =>
      site.stations[0].rain
        .filter(([at]) => at >= -24 && at < site.end)
        .map(([at, value]) => ({ time: at, hours: 1, value })),
    [site],
  )
  const ticks = useMemo(() => {
    const list: { time: number; label: string }[] = [{ time: 0, label: 'Now' }]
    for (let at = -24; at <= site.end; at += 1) {
      const hour = Number(clock(site, at, 'hour').slice(0, 2)) % 24
      if (hour === 0 && Math.abs(at) > 3) list.push({ time: at, label: clock(site, at, 'day') })
      else if (hour === 12 && at > 3 && at < 48) list.push({ time: at, label: '12:00' })
    }
    return list.sort((a, b) => a.time - b.time)
  }, [site])
  // A new address is drawn when the page has a moment to spare, and a running clock leaves it none on a slow
  // computer: the clock waits until the page asked for is there.
  const [drawn] = useSearchParams()
  const navigate = useNavigate()
  const tick = (to: number) => {
    if (playing && new URLSearchParams(window.location.search).toString() !== drawn.toString()) return
    setTime(to)
  }
  const turnTo = (id: PageId) => {
    go({ page: id })
    setTall(false)
    setSheet(id !== 'control')
  }
  const places = [
    ...twin.assets.map((item) => ({
      key: `asset-${item.id}`,
      group: 'Assets',
      title: item.name,
      detail: item.operator === item.name ? `${item.km.toFixed(1)} km` : item.operator,
      words: item.tags.join(' '),
      run: () => go({ page: 'control', asset: item.id, site: null, condition: null }),
    })),
    ...twin.sites.map((item) => ({
      key: `site-${item.id}`,
      group: 'Places',
      title: item.name,
      detail: `${item.region}, ${clock(item, 0, 'date')}`,
      run: () => go({ page: 'control', site: item.id, asset: null, condition: null }),
    })),
    ...conditions.map((item) => ({
      key: item.id,
      group: 'Conditions',
      title: item.name,
      detail: item.place,
      words: `${conditionNames[item.kind]} ${item.about}`,
      run: () => go({ page: 'control', condition: item.id, asset: null }),
    })),
    {
      key: 'digs',
      group: 'Pages',
      title: 'Digs side by side',
      detail: 'Three digging reports compared',
      words: `land parcels landowner owner right-of-way plan title consent locate ${twin.digs.flatMap((dig) => dig.parcels.map(({ pid }) => pid ?? '')).join(' ')}`,
      run: () => setDialog({ kind: 'digs' }),
    },
    ...rail.map((item) => ({
      key: `page-${item.id}`,
      group: 'Pages',
      title: item.label,
      detail: '',
      run: () => turnTo(item.id),
    })),
    ...explorers.map(({ view, title, detail, words }) => ({
      key: 'explore-' + view,
      group: 'Explore',
      title,
      detail,
      words: 'Explore BC maps ' + words,
      run: () => void navigate(explorerLink(view, state)),
    })),
    ...studies.map(({ view, title, detail }) => ({
      key: 'study-' + view,
      group: 'Transmission lines',
      title,
      detail,
      run: () => void navigate(corridorLink(view)),
    })),
  ].filter((item) =>
    `${item.title} ${item.detail} ${'words' in item ? item.words : ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const open = conditions.filter((item) => decisionOf(item.id) === 'open')
  const urgent = open
    .map((item) => outlook(item))
    .filter(isPressing)
    // Drills wait behind everything that is real.
    .sort((a, b) => Number(isDrill(a.condition)) - Number(isDrill(b.condition)) || byRisk(a, b))
    .map((item) => item.condition)
  const kinds = [...new Map(site.conditions.map((item) => [item.kind, item])).values()]
  const padding = {
    left: flat && simulating && !showPanel ? Math.round(window.innerWidth * 0.5) : compact ? 12 : 60,
    right: showPanel && (!compact || flat) ? (flat ? Math.round(window.innerWidth * 0.5) : 384) : 16,
    top: flat ? (simulating ? 64 : 20) : compact && !opened ? 120 : simulating && !compact ? 250 : 60,
    // The sheet covers 66% of the map on a phone held upright.
    bottom:
      compact && sheet && !flat
        ? Math.round((window.innerHeight - 104) * 0.66)
        : flat && simulating
          ? 12
          : Math.round(dockHeight),
  }
  // The list of conditions fills the map, and a phone's sheet covers its foot: the chip waits there.
  const listed = asList && page === 'control' && !opened && !simulating
  const changes = useChanges(!compact && !listed)
  const covered = compact && sheet && (!flat || simulating)
  // On a phone the what-if card needs the room: the timeline folds to its strip, and on its side the card has half.
  const folded = compact && simulating
  // Pages about an hour keep the hour in reach while their sheet is up.
  const slim = compact && !flat && sheet && page !== 'control'

  return (
    <div
      className="tw"
      data-page={page}
      style={
        {
          '--dock': `${Math.round(dockHeight)}px`,
          // What the panel covers of the map, for what is centred on the rest.
          '--side': showPanel && !compact ? '384px' : '0px',
        } as CSSProperties
      }
    >
      <nav className="tw-rail" aria-label="Twin pages">
        <Link to="/dev" aria-label="Dev library" title="Dev library" className="tw-logo">
          <svg
            width="20"
            height="20"
            viewBox="0 0 30 30"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M2 10 14 3 28 10 15 17ZM2 15 15 22 28 15M2 20 15 27 28 20" />
          </svg>
        </Link>
        {rail
          .filter(({ id }) => !compact || tabs.includes(id))
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-label={label}
              title={label}
              aria-current={page === id || (id === 'control' && page === 'session') ? 'page' : undefined}
              onClick={() => turnTo(id)}
            >
              <Icon size={compact ? 19 : 17} strokeWidth={1.7} />
              {compact && <span>{id === 'control' ? 'Map' : label}</span>}
            </button>
          ))}
        {compact && <More page={page} onPage={turnTo} />}
        {!compact && <Explore />}
        <span className="tw-grow" />
        <button
          type="button"
          aria-label="Sources and method"
          title="Sources and method"
          onClick={() => setDialog({ kind: 'sources' })}
        >
          <CircleHelp size={17} strokeWidth={1.7} />
        </button>
        <span className="tw-live" title="Replay running" />
      </nav>

      <CorridorHeader back={null} className="tw-bar">
        <Switcher />
        {!compact && (
          <Link to="?view=city" className="tw-city-link">
            <Building2 size={14} /> Live city
          </Link>
        )}
        <button
          type="button"
          className="tw-search"
          aria-label="Search assets, conditions, pages and BC maps"
          aria-keyshortcuts="Control+K Meta+K"
          aria-haspopup="dialog"
          onClick={() => setSearching(true)}
        >
          <Search size={13} />
          <span>Search assets, conditions, pages</span>
          <kbd>{isApplePlatform() ? '⌘K' : 'Ctrl+K'}</kbd>
        </button>
        <span className="tw-grow" />
        <Alerts list={urgent} />
        <span className="tw-replay" title={site.story}>
          <Clock3 size={12} /> Replay, {clock(site, 0, 'date')}
        </span>
        {onMap && !compact && (
          <button
            type="button"
            className="tw-iconbtn"
            aria-label={panel ? 'Hide panel' : 'Show panel'}
            aria-expanded={panel}
            onClick={() => setPanel(!panel)}
          >
            {panel ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
        )}
      </CorridorHeader>

      <main>
        {visitedMap && <TwinMap onMap={setMap} padding={padding} filter={filter} hidden={!onMap} steer={onMap} />}
        {onMap && page === 'control' && !opened && !simulating && (
          <div className="tw-title">
            <span>{site.region}</span>
            <h1>{site.name}</h1>
            <p>
              <i /> {site.story}
            </p>
            <div className="tw-filters" role="group" aria-label="Show conditions">
              <button type="button" aria-pressed={!filter} onClick={() => setFilter(null)}>
                All {site.conditions.length}
              </button>
              {!compact &&
                kinds.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    aria-pressed={filter === item.kind}
                    onClick={() => setFilter(filter === item.kind ? null : item.kind)}
                  >
                    <ConditionIcon kind={item.kind} size={11} /> {conditionNames[item.kind]}
                  </button>
                ))}
              <button type="button" aria-pressed={asList} onClick={() => setAsList(!asList)}>
                {asList ? <MapIcon size={11} /> : <List size={11} />} {asList ? 'Map' : 'List'}
              </button>
            </div>
          </div>
        )}
        {asList && page === 'control' && !opened && !simulating && (
          <div className="tw-cards">
            {lives
              .filter((item) => !filter || item.condition.kind === filter)
              .map((item) => (
                <button
                  key={item.condition.id}
                  type="button"
                  className="tw-card"
                  onClick={() => go({ condition: item.condition.id, asset: null })}
                >
                  <span>
                    <Dot level={item.level} /> <b>{item.condition.name}</b>
                  </span>
                  <small>{item.condition.place}</small>
                  <p>{item.condition.about}</p>
                </button>
              ))}
          </div>
        )}
        {onMap && <div className="tw-weather">{windWords(site, time)}</div>}
        {onMap && simulating && !compact && <SpanCards />}
        {onMap && (
          <div ref={setBottom} className="tw-bottom" data-slim={slim || undefined} data-folded={folded || undefined}>
            <ChangesSpoken changes={changes} />
            {!covered && <ChangesCard changes={changes} shuts={compact} />}
            {compact && !covered && <ChangesChip changes={changes} />}
            {simulating && (
              <SimulateDock
                onCompare={() => {
                  setPanel(true)
                  setSheet(true)
                }}
              />
            )}
            <div className="tw-card tw-timeline">
              <HorizonTimeline
                time={time}
                now={0}
                onTimeChange={tick}
                segments={segments}
                playing={playing}
                onPlayingChange={setPlaying}
                hoursPerSecond={2}
                horizons={[
                  { hours: 0, label: 'Now' },
                  { hours: 24, label: '24 h' },
                  { hours: 72, label: '3 days' },
                  ...(site.end > 140
                    ? [{ hours: Math.floor(site.end), label: `${Math.round(site.end / 24)} days` }]
                    : []),
                ]}
                bars={bars}
                barLabel="Rain"
                // The worst last, so that it is drawn over what comes minutes before or after it.
                marks={worstLast}
                onMark={(mark) =>
                  go({
                    condition: marks.find((item) => item.id === mark.id)!.condition.id,
                    asset: null,
                    page: 'control',
                    ...(simulating ? { mode: 'simulate' as const } : {}),
                  })
                }
                ticks={ticks}
                title={Math.abs(time) < 0.03 ? `Now, ${clock(site, 0)}` : clock(site, time)}
                subtitle={
                  Math.abs(time) < 0.03
                    ? site.zone
                    : `${inHours(time)[0].toUpperCase()}${inHours(time).slice(1)}${time > 0 ? `, forecast, trust ${forecastTrust(time).toLowerCase()}` : ', recorded'}`
                }
                formatTime={(at) => clock(site, at)}
                label="Replay time"
                colors={levelColors}
                action={
                  compact ? undefined : (
                    <>
                      <ChangesChip changes={changes} />
                      {ahead && (
                        <button type="button" className="tw-nextchip" onClick={() => setTime(ahead.time)}>
                          <Dot level={ahead.level} /> Next: {ahead.label}
                        </button>
                      )}
                    </>
                  )
                }
              />
              {simulating && <PlannedWork segments={segments} />}
            </div>
          </div>
        )}
        {onMap && compact && !(sheet && tall) && (
          <Button
            size="sm"
            variant="secondary"
            className="tw-sheetbtn"
            onClick={() => {
              setTall(false)
              setSheet(!sheet)
            }}
          >
            {sheet ? 'Show map' : 'Details'}
          </Button>
        )}
        {showPanel && (
          <aside
            className="tw-panel"
            aria-label="Details"
            key={`${page}-${opened}-${simulating}`}
            data-tall={(compact && tall) || undefined}
            data-slim={slim || undefined}
          >
            {compact && !flat && (
              <SheetHandle
                tall={tall}
                onTall={setTall}
                onClose={() => {
                  setTall(false)
                  setSheet(false)
                }}
              />
            )}
            {page === 'weather' ? (
              <WeatherPanel />
            ) : page === 'ground' ? (
              <GroundPanel map={map} />
            ) : page === 'vegetation' ? (
              <VegetationPanel />
            ) : tower ? (
              <TowerPanel map={map} />
            ) : pipe ? (
              <PipePanel />
            ) : stretch ? (
              <StretchPanel />
            ) : simulating ? (
              <SimulatePanel />
            ) : condition ? (
              <ConditionPanel />
            ) : asset ? (
              <AssetPanel />
            ) : (
              <OverviewPanel />
            )}
          </aside>
        )}
        {page === 'risk' && <RiskPage />}
        {page === 'missions' && <MissionsPage />}
        {page === 'log' && <LogPage />}
        {page === 'ask' && <AskPage />}
        {page === 'session' && <SessionPage />}
      </main>

      <SearchPalette
        open={searching}
        onOpenChange={(next) => {
          setSearching(next)
          if (!next) setQuery('')
        }}
        title="Search the twin"
        description="Assets, conditions, pages and BC maps"
        query={query}
        onQueryChange={setQuery}
        placeholder="Search assets, conditions, pages"
        items={places}
        onPick={(item) => item.run()}
        getKey={(item) => item.key}
        getGroup={(item) => item.group}
        renderOption={(item) => (
          <span className="flex flex-col">
            <b className="text-sm font-medium">{item.title}</b>
            {item.detail && <small className="text-xs text-muted-foreground">{item.detail}</small>}
          </span>
        )}
      />
      {dialog?.kind === 'mission' && <MissionDialog key={dialog.place?.name ?? dialog.condition ?? 'new'} />}
      {dialog?.kind === 'digs' && <DigsDialog />}
      {dialog?.kind === 'save' && <SaveDialog />}
      {dialog?.kind === 'sources' && <SourcesDialog />}
    </div>
  )
}

/** The bar on top of a phone's sheet: pull it up or down, or press it. */
function SheetHandle({
  tall,
  onTall,
  onClose,
}: {
  tall: boolean
  onTall: (tall: boolean) => void
  onClose: () => void
}) {
  const from = useRef<number | null>(null)
  const pulled = useRef(false)
  const drop = (event: PointerEvent<HTMLButtonElement>, settle: boolean) => {
    const by = from.current === null ? 0 : event.clientY - from.current
    from.current = null
    event.currentTarget.parentElement!.style.translate = ''
    if (!settle || Math.abs(by) < 36) return
    if (by < 0) onTall(true)
    else if (tall && by < 260) onTall(false)
    else onClose()
  }
  return (
    <button
      type="button"
      className="tw-handle"
      aria-label={tall ? 'Make the details smaller' : 'Make the details bigger'}
      aria-expanded={tall}
      onPointerDown={(event) => {
        from.current = event.clientY
        pulled.current = false
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (from.current === null) return
        const by = event.clientY - from.current
        if (Math.abs(by) > 6) pulled.current = true
        event.currentTarget.parentElement!.style.translate = `0 ${Math.max(0, by)}px`
      }}
      onPointerUp={(event) => drop(event, true)}
      onPointerCancel={(event) => drop(event, false)}
      onClick={() => !pulled.current && onTall(!tall)}
    />
  )
}

function ExploreLinks() {
  const state = useTwin()
  return explorers.map(({ view, title, detail }) => (
    <Link key={view} to={explorerLink(view, state)}>
      <b>{title}</b>
      <small>{detail}</small>
    </Link>
  ))
}

/** The region switcher changes the replay. These pages leave it entirely. */
function Explore() {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Link to="?view=city" title="Live city · Prince George" aria-label="Live city · Prince George">
        <Building2 size={17} strokeWidth={1.7} />
      </Link>
      <button
        ref={anchor}
        type="button"
        className="tw-explore"
        title="Explore BC maps"
        aria-label="Explore BC maps"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MapIcon size={17} strokeWidth={1.7} />
        <span>Maps</span>
      </button>
      <AnchoredPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        initialFocus
        role="dialog"
        ariaLabel="Explore BC maps"
        className="tw-switchlist"
      >
        <h3>Explore BC maps</h3>
        <ExploreLinks />
      </AnchoredPopover>
    </>
  )
}

/** The pages a phone's tab bar has no room for. */
function More({ page, onPage }: { page: PageId; onPage: (page: PageId) => void }) {
  const { setDialog } = useTwin()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const rest = rail.filter(({ id }) => !tabs.includes(id))
  const dialogs = [
    { kind: 'digs', label: 'Digs side by side', icon: Columns3 },
    { kind: 'sources', label: 'Sources and method', icon: CircleHelp },
  ] as const
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-current={rest.some(({ id }) => id === page) ? 'page' : undefined}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={19} strokeWidth={1.7} />
        <span>More</span>
      </button>
      <AnchoredPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        initialFocus
        role="dialog"
        ariaLabel="More pages"
        align="end"
        className="tw-switchlist tw-more"
      >
        {rest.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === page ? 'page' : undefined}
            onClick={() => {
              onPage(id)
              setOpen(false)
            }}
          >
            <Icon size={17} strokeWidth={1.7} /> {label}
          </button>
        ))}
        <hr />
        <h3>Explore BC maps</h3>
        <ExploreLinks />
        <hr />
        {dialogs.map(({ kind, label, icon: Icon }) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              setDialog({ kind })
              setOpen(false)
            }}
          >
            <Icon size={17} strokeWidth={1.7} /> {label}
          </button>
        ))}
        <Link to="/dev">
          <Layers3 size={17} strokeWidth={1.7} /> Dev library
        </Link>
      </AnchoredPopover>
    </>
  )
}

function Switcher() {
  const { twin, site, asset, go, conditions, outlook } = useTwin()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const regions = [...new Set(twin.sites.map((item) => item.region))]
  const pick = (to: Parameters<typeof go>[0]) => {
    go({ condition: null, mode: null, ...to })
    setOpen(false)
  }
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="tw-switch"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {asset?.name ?? site.name} <ChevronDown size={13} />
      </button>
      <AnchoredPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        initialFocus
        role="dialog"
        ariaLabel="Regions and assets"
        className="tw-switchlist"
      >
        {regions.map((region) => (
          <section key={region}>
            <h3>{region}</h3>
            {twin.sites
              .filter((item) => item.region === region)
              .map((item) => (
                <div key={item.id}>
                  <button
                    type="button"
                    aria-current={item === site && !asset ? 'true' : undefined}
                    onClick={() => pick({ site: item.id, asset: null })}
                  >
                    <b>{item.name}</b>
                    <small>{clock(item, 0, 'date')}</small>
                  </button>
                  {twin.assets
                    .filter((entry) => entry.site === item.id)
                    .map((entry) => {
                      const worst = conditions
                        .filter((condition) => condition.asset === entry.id)
                        .map((condition) => outlook(condition))
                        .sort(byRisk)[0]
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className="is-asset"
                          aria-current={entry === asset ? 'true' : undefined}
                          onClick={() => pick({ asset: entry.id, site: null })}
                        >
                          <span>
                            {worst && <Dot level={worst.level} />} {entry.name}
                          </span>
                          <small>{entry.km.toFixed(entry.km < 1 ? 1 : 0)} km</small>
                        </button>
                      )
                    })}
                </div>
              ))}
          </section>
        ))}
      </AnchoredPopover>
    </>
  )
}

function Alerts({ list }: { list: TwinCondition[] }) {
  const { go, twin, outlook } = useTwin()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="tw-iconbtn"
        aria-label={`Alerts, ${list.length} waiting`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell size={16} strokeWidth={1.7} />
        {list.length > 0 && <em>{list.length}</em>}
      </button>
      <AnchoredPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        initialFocus
        ariaLabel="Alerts"
        align="end"
        className="tw-switchlist"
      >
        <section>
          <h3>High risk now or within a day, not yet answered</h3>
          {list.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                go({ page: 'control', condition: item.id, asset: null })
                setOpen(false)
              }}
            >
              <span>
                <Dot level={outlook(item).level} /> <b>{item.name}</b> <Drill condition={item} />
              </span>
              <small>
                {twin.sites.find((site) => site.id === item.site)!.name},{' '}
                {outlook(item).level === 'high' ? 'high now' : inHours(outlook(item).crossing!)}
              </small>
            </button>
          ))}
          {!list.length && <p>Nothing waiting.</p>}
        </section>
      </AnchoredPopover>
    </>
  )
}

function SaveDialog() {
  const { setDialog, saved, setSaved, items, site, branch } = useTwin()
  const [name, setName] = useState(`Branch ${branch}, ${items.length} added`)
  const close = () => setDialog(null)
  return (
    <DialogShell open onOpenChange={(open) => !open && close()} title="Save simulation" size="md">
      <form
        className="tw-form"
        onSubmit={(event) => {
          event.preventDefault()
          setSaved([...saved.filter((item) => item.name !== name), { name, site: site.id, items }])
          close()
        }}
      >
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <p className="tw-muted">It is kept until this page is closed.</p>
        <Button type="submit" size="sm" disabled={!name.trim()}>
          Save
        </Button>
      </form>
    </DialogShell>
  )
}

function SourcesDialog() {
  const { setDialog, twin } = useTwin()
  const rivers = twin.sites.flatMap(({ conditions }) => conditions).find(({ fit }) => fit)?.fit
  const counts = [...new Set(twin.sites.map(({ stations }) => stations[0].forecast.spread.count))]
    .sort((a, b) => a - b)
    .join(' or ')
  return (
    <DialogShell
      open
      onOpenChange={(open) => !open && setDialog(null)}
      title="Sources and method"
      subtitle="What is real here and what is simulated"
      size="lg"
    >
      <div className="tw-method">
        <p>
          Most places replay a real event from public records. The clock stands at a real moment, and everything before
          it is what was recorded. After it, the page runs small models on the weather forecast that was out at that
          moment. What was recorded later is shown only where you ask what happened.
        </p>
        <h3>Real</h3>
        <p>
          Hotspots, weather, river gauge, pipeline incident and digging reports, line and river positions, terrain,
          satellite pictures, land parcels and the laser scans of 2019, 2021 and 2024.
        </p>
        <h3>Simulated</h3>
        <p>
          Everything after now, every what-if, and all missions, crews, replies and notices. Fire growth uses the
          Canadian Fire Behaviour Prediction equations on one fuel type. River flow is a one-tank model. {rivers} The
          runs of the ensemble carry those errors. Bank loss is set to match one reported exposure, on the flood the
          gauge went on to record. Slope strength assumes one soil.
        </p>
        <p>
          The best estimate runs on one forecast, NOAA&apos;s GFS. A likelihood counts runs of NOAA&apos;s ensemble,{' '}
          {counts} by place, each used once. That ensemble started hours earlier, so the best estimate can lie outside
          its spread. How fast the fire, the bank and the soil answer is also varied, by up to 45%, by hand. The drills
          read no weather: each has 24 runs with only its rate varied. A forecast cell is about 28 km from north to
          south, or 111 km in 2018, and smooths valleys away. Nothing is corrected for that.
        </p>
        <p>
          The McBride line and four of the conditions west of Prince George are made up, so that every kind of alarm can
          be tried. They carry a Drill tag wherever they are listed.
        </p>
        <h3>3D models</h3>
        <p>
          Towers stand where OpenStreetMap or a laser scan has them, except on the McBride line, where they are spaced
          evenly. Their shape and size are assumed from the voltage unless a scan measured them. Buildings, tanks and
          stacks have mapped outlines and assumed heights. Models are drawn larger than life from far away, and the real
          pipes are buried: they stand on supports here so that their route can be seen.
        </p>
        <h3>Set by hand</h3>
        <p>
          Thresholds, consequence scores, driver weights, work costs, the limits for working in weather, and the drone's
          cameras, speeds and battery. None of this is for operating a pipeline or a power line.
        </p>
        <h3>Places</h3>
        {twin.sites.map((site) => (
          <div key={site.id}>
            <b>
              {site.name}, {clock(site, 0)}
            </b>
            <p>{site.story}</p>
            <Sources
              list={[
                ...new Map(
                  site.conditions.flatMap((item) => item.sources).map((source) => [source.href, source]),
                ).values(),
              ]}
            />
          </div>
        ))}
      </div>
    </DialogShell>
  )
}

const Frame = ({ children }: { children: ReactNode }) => <CorridorWorkspace>{children}</CorridorWorkspace>

export default function TwinRoot() {
  const { twin, failed, retry } = useTwinData()
  return (
    <Frame>
      {twin ? (
        <TwinProvider twin={twin}>
          <Shell />
        </TwinProvider>
      ) : (
        <div className="tw tw-loading">
          {failed ? (
            <p role="alert">
              The replay data did not load.{' '}
              <Button size="sm" variant="outline" onClick={retry}>
                Try again
              </Button>
            </p>
          ) : (
            <p role="status">Loading the replays…</p>
          )}
        </div>
      )}
    </Frame>
  )
}
