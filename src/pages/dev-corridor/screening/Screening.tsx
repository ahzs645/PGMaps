import {
  startTransition,
  useOptimistic,
  type Ref,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUp, ArrowUpRight, CircleHelp, RotateCcw, SlidersHorizontal, Sun, Wind } from 'lucide-react'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToolState } from '@/lib/state/web/ToolState'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useRead } from '@/lib/state/web/hooks'
import { gridRead } from './state/web'
import { ANY_SLOPE, defaults, fmt, fromLngLat, km2, screen, share, type Grid, type Limits, type Result } from './model'
import { settings, patch, type Settings } from './route'
import { Board } from './Board'
import { Story, Steps, Cell, Legend } from './Story'
import { ReachPlot } from './ReachPlot'
import { Sources } from './Sources'
import gridUrl from './bc.bin.gz?url'
import './screening.css'

const choices = [
  { value: 'either', label: 'Either' },
  { value: 'wind', label: 'Wind', icon: Wind },
  { value: 'solar', label: 'Solar', icon: Sun },
] as const

function Criteria({
  limits: l,
  update,
  host,
  back,
}: {
  limits: Limits
  update: (changes: Partial<Settings>) => void
  host: Ref<HTMLElement>
  back?: () => void
}) {
  return (
    <section ref={host} className="bc-filters" aria-label="Screening criteria">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Criteria</h2>
        {back && (
          <Button size="xs" variant="ghost" onClick={back}>
            <ArrowUp />
            Back to map
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => update(defaults)} aria-label="Reset criteria">
          <RotateCcw />
          Reset
        </Button>
      </div>
      <SegmentedControl
        options={choices}
        value={l.resource}
        label="Resource test"
        onChange={(resource) => update({ resource })}
      />
      <NumericRangeField
        label="Wind at 100 m"
        min={4}
        max={10}
        step={0.1}
        value={l.wind}
        display={'≥ ' + l.wind.toFixed(1) + ' m/s'}
        inputClassName="accent-[var(--tone)]"
        disabled={l.resource === 'solar'}
        className="bc-range bc-wind"
        onChange={(wind) => update({ wind })}
      />
      <NumericRangeField
        label="Annual solar yield"
        min={700}
        max={1300}
        step={100}
        value={l.solar}
        display={'≥ ' + fmt(l.solar) + ' kWh/kWp'}
        inputClassName="accent-[var(--tone)]"
        disabled={l.resource === 'wind'}
        className="bc-range bc-solar"
        onChange={(solar) => update({ solar })}
      />
      <NumericRangeField
        label="Line reach"
        min={1}
        max={100}
        value={l.distance}
        display={'≤ ' + l.distance + ' km'}
        inputClassName="accent-[var(--tone)]"
        className="bc-range bc-reach"
        onChange={(distance) => update({ distance })}
      />
      <NumericRangeField
        label="Mean slope"
        min={2}
        max={ANY_SLOPE}
        value={l.slope}
        display={l.slope === ANY_SLOPE ? 'Any' : '< ' + l.slope + '°'}
        inputClassName="accent-[var(--tone)]"
        className="bc-range bc-slope"
        onChange={(slope) => update({ slope })}
      />
      <CheckboxField
        checked={l.parks}
        onCheckedChange={(parks) => update({ parks })}
        label="Exclude BC protected lands"
      />
    </section>
  )
}

function Summary({ result: r, limits: l, adjust }: { result: Result; limits: Limits; adjust?: () => void }) {
  const parts = [
    ...(l.resource !== 'solar'
      ? [{ label: l.resource === 'either' ? 'Wind only' : 'Wind', n: r.netWind - r.both, color: '#ffb454' }]
      : []),
    ...(l.resource !== 'wind'
      ? [{ label: l.resource === 'either' ? 'Solar only' : 'Solar', n: r.netSolar - r.both, color: '#ff81ae' }]
      : []),
    ...(l.resource === 'either' ? [{ label: 'Both', n: r.both, color: '#fffada' }] : []),
  ]
  return (
    <section className="bc-summary" aria-label="Final screening result">
      <span className="bc-eyebrow">British Columbia · 1 km grid</span>
      <h1>Wind &amp; solar</h1>
      <div className="bc-total" aria-live="polite">
        <strong>{share(r.net, r.area)}</strong>
        <span>
          {km2(r.net)}
          <small>pass the screen</small>
        </span>
      </div>
      <div className="bc-strip" aria-hidden="true">
        {parts.map((p) => (
          <i key={p.label} style={{ width: (p.n / Math.max(1, r.net)) * 100 + '%', background: p.color }} />
        ))}
      </div>
      <dl>
        {parts.map((p) => (
          <div key={p.label}>
            <dt>{p.label}</dt>
            <dd style={{ color: p.color }}>{fmt(p.n)} km²</dd>
          </div>
        ))}
      </dl>
      <p className="bc-soft text-xs flex items-center justify-between">
        <span>
          {km2(r.area)} total · {fmt(r.unknown)} cells unscored
        </span>
        {adjust && (
          <Button size="xs" variant="secondary" onClick={adjust} aria-label="Adjust screening criteria">
            <SlidersHorizontal />
            Adjust
          </Button>
        )}
      </p>
    </section>
  )
}

function Explore({ grid }: { grid: Grid }) {
  const [params, setParams] = useSearchParams()
  const [sources, showSources] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const filters = useRef<HTMLElement>(null)
  const compact = useMediaQuery('(max-width: 880px), (max-height: 540px)')
  const route = useMemo(() => settings(params, grid), [params, grid])
  const [current, preview] = useOptimistic(route)
  const latest = useRef(setParams)
  useLayoutEffect(() => {
    latest.current = setParams
  }, [setParams])
  const update = useCallback(
    (changes: Partial<Settings>) => {
      // A final scroll event can arrive while another view is loading.
      const query = new URLSearchParams(window.location.search)
      if (query.get('view') !== 'screening') return
      const next = patch(query, changes)
      // BrowserRouter navigates in a transition. Keep controlled checkboxes and
      // ranges in step with the pointer until that navigation has committed.
      startTransition(() => {
        preview(settings(next, grid))
        latest.current(next, { replace: true })
      })
    },
    [preview, grid],
  )
  const { wind, solar, resource, distance, slope, parks, cell } = current
  const result = useMemo(
    () => screen(grid, { wind, solar, resource, distance, slope, parks }),
    [grid, wind, solar, resource, distance, slope, parks],
  )
  const pg = fromLngLat(grid, -122.7497, 53.9171)!
  const story = { settings: current, result, go: (stage: Settings['stage']) => update({ stage }) }
  return (
    <main className="bc-screen" data-testid="bc-screening">
      <header className="bc-header">
        <Link to="/dev/corridor" className="bc-brand" title="Back to corridor">
          <ArrowLeft size={16} />
          <strong>PGMaps</strong>
          <span>Corridor</span>
        </Link>
        <span className="bc-header-label">Energy screening</span>
        <Link to="?view=energy" className="ml-auto">
          Energy atlas
          <ArrowUpRight size={14} />
        </Link>
        <Button variant="ghost" size="sm" onClick={() => showSources(true)} aria-label="Data and method">
          <CircleHelp />
          <span>Data and method</span>
        </Button>
      </header>
      <div className="bc-content" ref={body}>
        <aside className="bc-sidebar">
          <Summary
            result={result}
            limits={current}
            adjust={compact ? () => filters.current?.scrollIntoView({ block: 'start' }) : undefined}
          />
          <Criteria
            limits={current}
            update={update}
            host={filters}
            back={compact ? () => body.current?.scrollTo(0, 0) : undefined}
          />
          <ReachPlot result={result} limits={current} choose={(distance) => update({ distance })} />
          <Link className="bc-point-link" to="?view=energy&mode=solar">
            Compare municipal solar estimates <ArrowUpRight size={14} />
          </Link>
        </aside>
        <section className="bc-board" aria-label="British Columbia wind and solar screening">
          <Board grid={grid} result={result} settings={current} pg={pg} update={update} />
          <Steps {...story} />
          {cell !== null && (
            <Cell cell={cell} grid={grid} pg={pg} result={result} close={() => update({ cell: null })} />
          )}
          <Legend result={result} settings={current} />
          <Story {...story} />
          <footer>
            <Button size="2xs" variant="ghost" onClick={() => showSources(true)}>
              Global Wind Atlas 4.0 · NRCan · BC · Mapzen
            </Button>
            <span>Regional comparison only</span>
          </footer>
        </section>
      </div>
      {sources && <Sources grid={grid} result={result} close={() => showSources(false)} />}
    </main>
  )
}

function Load() {
  const { data, error, retry } = useRead(gridRead(gridUrl))
  if (data) return <Explore grid={data} />
  return (
    <main className="bc-screen bc-loading">
      {error ? (
        <div role="alert">
          <h1>Couldn’t load the BC screening grid</h1>
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : (
        <p role="status">Loading the BC wind and solar grid…</p>
      )}
      <Link to="/dev/corridor">Back to the corridor</Link>
    </main>
  )
}

export default function Screening() {
  return (
    <WorkspaceProvider theme="dark" responsive="viewport" placement="viewport" className="h-full">
      <ToolState>
        <Load />
      </ToolState>
    </WorkspaceProvider>
  )
}
