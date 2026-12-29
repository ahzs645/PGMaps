import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { StyledSelect } from '@/components/ui/styled-select'
import { useAtom } from '@effect/atom-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Box,
  Check,
  Crosshair,
  ChevronRight,
  Database,
  UtilityPole,
  Layers as LayersIcon,
  MapPin,
  Minus,
  PanelRight,
  Orbit,
  Plus,
  Route,
  Search,
  Square,
  Wind,
  X,
} from 'lucide-react'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { Observations } from './Observations'
import { SimulationTimeline } from './SimulationTimeline'
import { type MapRef } from '@/components/ui/map'
import { MapToolbarButton, SearchInput } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { CorridorMap, layerNames, type Layers } from './CorridorMap'
import { ConditionRow, type Scene } from './ConditionUI'
import { PlanDialog, Sidebar } from './Sidebar'
import { lineAcknowledgedAtom, lineConditionAtom, linePlansAtom, lineStepAtom, lineTowerAtom } from './state/visit'
import { locationAt, nowStep, winds, type Condition } from './scenario'
import { LineContext, princeGeorgeLine, mcbrideLine, useLine } from './transmission'
import { LineInfo, TowerControls, SourcesDialog } from './LineInfo'
import type { Flight } from './camera'
import './corridor.css'

const AssemblyDialog = lazy(() => import('./AssemblyDialog'))

function SearchBox({ scene }: { scene: Scene }) {
  const input = useRef<HTMLInputElement>(null)
  const { sites: conditions } = useLine()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const results = conditions.filter((c) =>
    [c.name, c.site, c.asset].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !(e.target instanceof HTMLInputElement) &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault()
        setOpen(true)
        requestAnimationFrame(() => input.current?.focus())
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  function select(item: Condition | null) {
    setOpen(false)
    setQuery('')
    input.current?.blur()
    scene.onSelect(item)
  }
  return (
    <div
      className={`cw-search ${open ? 'is-open' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
          input.current?.blur()
        }
        if (e.key === 'Enter' && e.target === input.current && results[0]) select(results[0])
      }}
    >
      <button
        className="cw-icon-btn cw-mobile"
        aria-label="Search"
        onClick={() => {
          setOpen(true)
          requestAnimationFrame(() => input.current?.focus())
        }}
      >
        <Search size={17} />
      </button>
      <SearchInput
        ref={input}
        aria-label="Search conditions and assets"
        icon
        placeholder="Search conditions and assets"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onClear={() => {
          setQuery('')
          input.current?.focus()
        }}
        onFocus={() => setOpen(true)}
      />
      {!open && !query && <kbd>/</kbd>}
      {open && (
        <div className="cw-results cw-glass">
          {results.map((c) => (
            <ConditionRow key={c.id} scene={{ ...scene, onSelect: select }} condition={c} />
          ))}
          {!results.length && <p className="cw-empty">No matching conditions or assets.</p>}
        </div>
      )}
    </div>
  )
}

function Corridor() {
  const { id: lineId, pg, sites: conditions, centreSupport, nearestSupport, path, name } = useLine()
  const [flying, setFlying] = useState<Flight | null>(null)
  const [clearance, setClearance] = useState(true)
  const [params, setParams] = useSearchParams()
  const view = params.get('view')
  const mode = view === 'lidar' || view === 'fire' ? view : null
  const compact = useMediaQuery('(max-width: 820px)')
  const [map, setMap] = useState<MapRef | null>(null)
  const [activeId, setActiveId] = useAtom(lineConditionAtom(lineId))
  const active = conditions.find((item) => item.id === activeId) ?? null
  const [highlight, setHighlight] = useState<Condition | null>(null)
  const [savedStep, setStep] = useAtom(lineStepAtom(lineId))
  const step = savedStep ?? nowStep
  const [side, setSide] = useState(!compact)
  const [tilted, setTilted] = useState(true)
  const [layersOpen, setLayersOpen] = useState(false)
  const [layers, setLayers] = useState<Layers>({ line: true, zones: true, places: true, vegetation: pg })
  const [acknowledged, setAcknowledged] = useAtom(lineAcknowledgedAtom(lineId))
  const [plans, setPlans] = useAtom(linePlansAtom(lineId))
  const [planning, setPlanning] = useState<Condition | null>(null)
  const [assembly, setAssembly] = useState<(number | null)[] | null>(null)
  const [sources, setSources] = useState(false)
  const [tower, setTower] = useAtom(lineTowerAtom(lineId))
  const [across, setAcross] = useState(false)
  const [tour, setTour] = useState(false)
  const [frame, setFrame] = useState(0)
  const stopTour = useCallback(() => {
    setTour(false)
    setFlying(null)
  }, [])
  const inset = side && !compact ? 350 : 0

  const select = useCallback(
    (item: Condition | null) => {
      setTour(false)
      setFlying(null)
      setHighlight(null)
      setTower(null)
      setActiveId(item?.id ?? null)
      setFrame((n) => n + 1)
      setLayersOpen(false)
      if (compact) setSide(false)
      else if (item) setSide(true)
    },
    [compact, setActiveId, setTower],
  )

  const inspect = useCallback(
    (index: number) => {
      select(null)
      setTower(index)
      setTilted(true)
      setLayers((old) => (old.line ? old : { ...old, line: true }))
      setSide(!compact)
    },
    [compact, select, setTower],
  )

  function showAssembly() {
    if (tower === null) return
    stopTour()
    map?.stop()
    const factor = map?.getTerrain()?.exaggeration ?? 1
    setAssembly(
      path.slice(tower, tower + 2).map((s) => {
        const z = map?.queryTerrainElevation(s.point)
        return z != null && Number.isFinite(z) && factor > 0 ? z / factor : null
      }),
    )
  }

  function switchView(view: string) {
    setAssembly(null)
    stopTour()
    setSources(false)
    setLayersOpen(false)
    setHighlight(null)
    setSide(!compact)
    // The replay lives at the bare route. An empty view still opens the Prince George line.
    setParams(view === 'replay' ? {} : { view })
  }
  function showData() {
    stopTour()
    setSources(true)
  }

  useEffect(() => {
    if (!tour || mode) return
    const id = setTimeout(() => {
      const next = active ? conditions[conditions.indexOf(active) + 1] : conditions[0]
      setActiveId(next?.id ?? null)
      if (!next) setTour(false)
    }, 5500)
    return () => clearTimeout(id)
  }, [tour, active, mode, conditions, setActiveId])

  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || planning || sources || assembly || e.defaultPrevented) return
      if (mode) {
        if (compact && side) setSide(false)
        else setParams({ view: 'prince-george' })
        return
      }
      if (layersOpen) setLayersOpen(false)
      else if (tour || flying) {
        stopTour()
        map?.stop()
      } else if (compact && side) setSide(false)
      else if (active || tower !== null) select(null)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [
    layersOpen,
    tour,
    flying,
    active,
    tower,
    sources,
    assembly,
    planning,
    compact,
    side,
    select,
    stopTour,
    map,
    mode,
    setParams,
  ])

  const scene: Scene = {
    active,
    hour: step / 4,
    acknowledged,
    onSelect: select,
    onAcknowledge: ({ id }) => {
      stopTour()
      setAcknowledged((old) => (old.includes(id) ? old.filter((key) => key !== id) : [...old, id]))
    },
  }
  return (
    <div className="cw" style={{ '--inset': `${inset}px` } as CSSProperties}>
      <header>
        <Link to="/dev" aria-label="PGMaps dev library" className="cw-brand" title="Back to dev library">
          <svg
            width="27"
            height="28"
            viewBox="0 0 30 30"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d="M2 10 14 3 28 10 15 17ZM2 15 15 22 28 15M2 20 15 27 28 20" />
          </svg>
          PGMaps
        </Link>
        <span className="cw-crumb">/</span>
        <Link to="/dev/corridor" className="cw-crumb">
          Corridor watch
        </Link>
        {!mode && <SearchBox scene={scene} />}
        <div className="cw-view">
          <i className="cw-dot" style={{ background: mode ? '#71ebda' : undefined }} />
          <StyledSelect
            className="cw-view-trigger"
            aria-label="Corridor view"
            value={mode ?? (pg ? 'prince-george' : 'mcbride')}
            onChange={(event) => switchView(event.target.value)}
          >
            <option value="prince-george">Prince George</option>
            <option value="mcbride">McBride</option>
            <option value="lidar">LiDAR spans</option>
            <option value="fire">Fire history</option>
            <option value="city">Live city · Prince George</option>
            <option value="mining">BC mining</option>
            <option value="forests">BC forests</option>
            <option value="energy">BC energy</option>
            <option value="tabletop">Tabletop models</option>
            <option value="screening">Wind & solar screening</option>
            <option value="replay">Corridor replay</option>
          </StyledSelect>
        </div>
        <ResponsiveToolbar
          label="Corridor actions"
          moreLabel="More corridor actions"
          size="field"
          tight
          className="min-w-0 flex-1 justify-end max-w-60 [&>button]:text-white [&>button]:bg-background [&>button:hover]:bg-accent"
          actions={[
            {
              id: 'data',
              label: 'Data sources and gaps',
              icon: Database,
              iconOnly: true,
              menuOrder: 2,
              onSelect: showData,
            },
            !mode && {
              id: 'tour',
              label: tour ? 'Stop tour' : 'Start tour',
              icon: tour ? Square : Route,
              iconOrder: 1,
              menuOrder: tour ? undefined : 3,
              onSelect: () => {
                if (tour) {
                  stopTour()
                  map?.stop()
                  return
                }
                select(conditions[0])
                setTilted(true)
                setTour(true)
              },
            },
            {
              id: 'sidebar',
              label: 'Toggle sidebar',
              icon: PanelRight,
              iconOnly: true,
              expanded: side,
              onSelect: () => {
                stopTour()
                setSide(!side)
                setHighlight(null)
              },
            },
          ]}
        />
      </header>
      {mode ? (
        <Observations
          key={mode}
          mode={mode}
          sidebar={inset}
          compact={compact}
          side={side}
          close={() => setSide(false)}
          back={() => switchView('mcbride')}
        />
      ) : (
        <div
          className="cw-stage"
          onPointerDown={(e) => {
            if (!(e.target as Element).closest('.cw-tools')) setLayersOpen(false)
          }}
        >
          <CorridorMap
            scene={scene}
            onMap={setMap}
            tower={tower}
            flight={flying}
            onTower={setTower}
            across={across}
            inspect={inspect}
            clearance={clearance}
            highlight={highlight}
            layers={layers}
            tilted={tilted}
            sidebar={inset}
            compact={compact}
            frame={frame}
            openPanel={() => {
              stopTour()
              setSide(true)
            }}
            onGesture={stopTour}
          />
          <div className="cw-heading">
            {active || tower !== null ? (
              <button className="cw-back" onClick={() => select(null)}>
                <ArrowLeft size={16} />
                {name}
              </button>
            ) : (
              <span className="cw-location">
                <MapPin size={13} />
                {pg ? 'British Columbia · Simulation' : 'McBride, British Columbia'}
              </span>
            )}
            <h1>{tower !== null ? (pg ? 'Prince George' : 'McBride line') : (active?.site ?? name)}</h1>
            {tower === null ? (
              <button
                className="cw-line-name"
                onClick={() => inspect(active ? nearestSupport(locationAt(active, scene.hour)) : centreSupport)}
              >
                <UtilityPole size={15} /> Inspect 3D line <ChevronRight size={14} />
              </button>
            ) : (
              <button className="cw-line-name" onClick={showData}>
                {pg ? 'OpenStreetMap · LidarBC' : 'Simulated towers'} <ChevronRight size={14} />
              </button>
            )}
          </div>
          <div className="cw-weather cw-glass">
            <Wind size={16} />
            NW {winds.get(String(step))} km/h
          </div>
          <div className="cw-tools">
            <div className="cw-glass map-pane-controls">
              <MapToolbarButton
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => {
                  stopTour()
                  map?.zoomIn()
                }}
              >
                <Plus size={18} />
              </MapToolbarButton>
              <MapToolbarButton
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => {
                  stopTour()
                  map?.zoomOut()
                }}
              >
                <Minus size={18} />
              </MapToolbarButton>
            </div>
            <div className="cw-glass map-pane-controls">
              <MapToolbarButton
                aria-label="Reset view"
                title="Reset view"
                onClick={() => {
                  setTilted(true)
                  select(null)
                }}
              >
                <Crosshair size={17} />
              </MapToolbarButton>
              <MapToolbarButton
                aria-label="3D terrain"
                aria-pressed={tilted}
                title={tilted ? 'Switch to 2D' : 'Switch to 3D'}
                onClick={() => {
                  stopTour()
                  if (tower !== null) select(null)
                  setTilted(!tilted)
                }}
              >
                {tilted ? '2D' : '3D'}
              </MapToolbarButton>
            </div>
            <div className="cw-glass map-pane-controls">
              <MapToolbarButton
                aria-label="Map layers"
                aria-expanded={layersOpen}
                title="Map layers"
                onClick={() => setLayersOpen(!layersOpen)}
              >
                <LayersIcon size={17} />
              </MapToolbarButton>
            </div>
            {layersOpen && (
              <div className="cw-layers cw-glass">
                <div className="mb-1 flex items-center justify-between pl-2 text-sm">
                  Map layers
                  <button className="cw-icon-btn" aria-label="Close layers" onClick={() => setLayersOpen(false)}>
                    <X size={15} />
                  </button>
                </div>
                {(Object.keys(layerNames) as (keyof Layers)[])
                  .filter((key) => pg || key !== 'vegetation')
                  .map((key) => (
                    <ToggleRow
                      label={layerNames[key]}
                      key={key}
                      active={layers[key]}
                      activeClassName="border-transparent bg-white/5 text-white"
                      trailing={layers[key] ? <Check size={15} /> : null}
                      onClick={() => {
                        if (key === 'line' && tower !== null) select(null)
                        setLayers({ ...layers, [key]: !layers[key] })
                      }}
                    />
                  ))}
              </div>
            )}
          </div>
          {tower !== null && (
            <div className="cw-flight">
              <button className="cw-btn cw-glass" onClick={showAssembly}>
                <Box size={15} />
                3D parts
              </button>
              {pg && (
                <>
                  <button
                    className="cw-btn cw-glass"
                    aria-pressed={flying?.kind === 'orbit'}
                    onClick={() => {
                      if (flying?.kind === 'orbit') stopTour()
                      else setFlying({ kind: 'orbit', from: tower, across: false })
                    }}
                  >
                    {flying?.kind === 'orbit' ? <Square size={13} /> : <Orbit size={15} />}
                    {flying?.kind === 'orbit' ? 'Stop orbit' : 'Orbit'}
                  </button>
                  <button
                    className="cw-btn cw-glass"
                    aria-pressed={flying?.kind === 'spans'}
                    onClick={() => {
                      if (flying?.kind === 'spans') {
                        stopTour()
                        map?.stop()
                        return
                      }
                      const from = tower === path.length - 1 ? 0 : tower
                      setTower(from)
                      setFlying({ kind: 'spans', from, across })
                    }}
                  >
                    {flying?.kind === 'spans' ? <Square size={13} /> : <Route size={15} />}
                    {flying?.kind === 'spans' ? 'Stop flight' : 'Fly spans'}
                  </button>
                </>
              )}
            </div>
          )}
          {tower !== null && (
            <TowerControls
              index={tower}
              inspect={inspect}
              across={across}
              onView={(next) => {
                stopTour()
                setFrame((n) => n + 1)
                setAcross(next)
              }}
            />
          )}
          <SimulationTimeline suspended={!!assembly} step={step} setStep={setStep} onSelect={select} />
          {side && (
            <aside>
              {tower !== null ? (
                <LineInfo
                  index={tower}
                  hour={scene.hour}
                  clearance={clearance}
                  toggleClearance={() => setClearance(!clearance)}
                  onClose={() => {
                    stopTour()
                    setSide(false)
                  }}
                  onBack={() => select(null)}
                  showData={showData}
                />
              ) : (
                <Sidebar
                  scene={scene}
                  plans={plans}
                  onHover={setHighlight}
                  onPlan={(item) => {
                    stopTour()
                    setPlanning(item)
                  }}
                  onClose={() => {
                    setSide(false)
                    setHighlight(null)
                  }}
                />
              )}
            </aside>
          )}

          {planning && (
            <PlanDialog
              condition={planning}
              plans={plans}
              onClose={() => setPlanning(null)}
              onChange={(value) => {
                setPlans(value)
                setPlanning(null)
              }}
            />
          )}
        </div>
      )}
      {assembly && tower !== null && (
        <Suspense
          fallback={
            <div className="cw-assembly-loading" role="status">
              Loading 3D parts…
            </div>
          }
        >
          <AssemblyDialog index={tower} terrain={assembly} onClose={() => setAssembly(null)} />
        </Suspense>
      )}
      {sources && <SourcesDialog onClose={() => setSources(false)} onView={switchView} />}
    </div>
  )
}

/** The surveyed-line views: the drawn power line, the laser scan and the fire history, by `?view=`. */
export default function LineViews() {
  const [params] = useSearchParams()
  const pg = !['mcbride', 'lidar', 'fire'].includes(params.get('view') ?? '')
  const line = pg ? princeGeorgeLine : mcbrideLine
  return (
    <WorkspaceProvider theme="dark" responsive="viewport" placement="viewport">
      <LineContext.Provider value={line}>
        <Corridor key={line.id} />
      </LineContext.Provider>
    </WorkspaceProvider>
  )
}
