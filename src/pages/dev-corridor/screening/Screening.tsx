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
import { diagramForPoint } from '../shell/handoff'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUp, ArrowUpRight, CircleHelp, RotateCcw, SlidersHorizontal, Sun, Wind } from 'lucide-react'
import { CorridorHeader, CorridorViewMenu, CorridorWorkspace } from '../shell/CorridorShell'
import { cssPictureColour } from '@/lib/theme/picture'
import { formatNumber } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useRead } from '@/lib/state/web/hooks'
import { gridRead } from './state/web'
import {
  ANY_SLOPE,
  centre,
  defaults,
  fromLngLat,
  km2,
  screen,
  share,
  type Grid,
  type Limits,
  type Result,
} from './model'
import { settings, patch, type Settings } from './route'
import { Board } from './Board'
import { Story, Steps, Cell, Legend } from './Story'
import { ReachPlot } from './ReachPlot'
import { Sources } from './Sources'
import { corridorData } from '../corridorData'

const gridUrl = corridorData('screening/bc.bin.gz')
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
        display={'≥ ' + formatNumber(l.solar) + ' kWh/kWp'}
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

/** What passes, over the picture as every view's heading is. */
function Heading({ result: r, adjust }: { result: Result; adjust?: () => void }) {
  return (
    <section className="cv-heading" aria-label="Final screening result">
      <span>British Columbia · 1 km grid</span>
      <h1>Wind &amp; solar</h1>
      <p aria-live="polite">
        <strong>{share(r.net, r.area)}</strong> · {km2(r.net)} pass the screen
      </p>
      <small>
        {km2(r.area)} total · {formatNumber(r.unknown)} cells unscored
      </small>
      <small>Regional comparison only</small>
      {adjust && (
        <Button size="xs" variant="outline" onClick={adjust} aria-label="Adjust screening criteria">
          <SlidersHorizontal />
          Adjust
        </Button>
      )}
    </section>
  )
}

function Breakdown({ result: r, limits: l }: { result: Result; limits: Limits }) {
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
    <section className="bc-breakdown" aria-label="Passing area by resource">
      <h2>Passing area</h2>
      <div className="bc-strip" aria-hidden="true">
        {parts.map((p) => (
          <i
            key={p.label}
            style={{ width: (p.n / Math.max(1, r.net)) * 100 + '%', background: cssPictureColour(p.color) }}
          />
        ))}
      </div>
      <dl>
        {parts.map((p) => (
          <div key={p.label}>
            <dt>{p.label}</dt>
            <dd style={{ color: cssPictureColour(p.color) }}>{formatNumber(p.n)} km²</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Explore({ grid }: { grid: Grid }) {
  const [params, setParams] = useSearchParams()
  const [sources, showSources] = useState(false)
  const page = useRef<HTMLElement>(null)
  const filters = useRef<HTMLElement>(null)
  const compact = useMediaQuery('(max-width: 760px)')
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
    <main ref={page} className="bc-screen" data-testid="bc-screening">
      <CorridorHeader>
        <CorridorViewMenu
          view="screening"
          linkFor={(view) =>
            view === 'diagram' && cell !== null
              ? diagramForPoint(centre(grid, cell), cell === pg ? 'Prince George' : 'Screening cell', 500)
              : undefined
          }
        />
        <Link to="?view=energy" className="bc-link">
          Energy atlas
          <ArrowUpRight size={14} />
        </Link>
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={() => showSources(true)}
          aria-label="Data and method"
          title="Data and method"
        >
          <CircleHelp size={18} />
        </Button>
      </CorridorHeader>
      <div className="cv-body">
        <section className="cv-stage" aria-label="British Columbia wind and solar screening">
          <Board grid={grid} result={result} settings={current} pg={pg} update={update}>
            <Heading
              result={result}
              adjust={compact ? () => filters.current?.scrollIntoView({ block: 'start' }) : undefined}
            />
          </Board>
          <Legend result={result} settings={current} />
          <Steps {...story} />
          <Story {...story} />
        </section>
        <aside className="cv-side" aria-label="Screening controls">
          <div className="cv-scroll">
            {cell !== null && (
              <Cell cell={cell} grid={grid} pg={pg} result={result} close={() => update({ cell: null })} />
            )}
            <Breakdown result={result} limits={current} />
            <Criteria
              limits={current}
              update={update}
              host={filters}
              back={compact ? () => page.current?.scrollTo(0, 0) : undefined}
            />
            <ReachPlot result={result} limits={current} choose={(distance) => update({ distance })} />
            <Link className="bc-link" to="?view=energy&mode=solar">
              Compare municipal solar estimates <ArrowUpRight size={14} />
            </Link>
          </div>
        </aside>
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
    <CorridorWorkspace className="h-full">
      <Load />
    </CorridorWorkspace>
  )
}
