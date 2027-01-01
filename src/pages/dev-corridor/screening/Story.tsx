import { Link } from 'react-router-dom'
import { diagramForPoint } from '../shell/handoff'
import { useLayoutEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, RotateCcw, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { formatNumber } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import {
  stages,
  ANY_SLOPE,
  NEAR,
  PARK,
  PASS,
  PROTECTED,
  PV,
  WIND,
  SOLAR,
  UNKNOWN,
  MISSING,
  NO_HEIGHT,
  STEEP,
  km2,
  share,
  centre,
  type Stage,
  type Grid,
  type Result,
} from './model'
import type { Settings } from './route'

const names = ['Terrain', 'Wind', 'Solar', 'Line reach', 'Exclusions', 'Result']
const accents = ['#91c6ca', '#ffb656', '#ff82af', '#80d7ff', '#c7a6fd', '#85ecd1']
const tag = (i: number) => '0' + (i + 1)

export function Steps({ result: r, settings, go }: StoryProps) {
  const values = [r.area, r.windy, r.sunny, r.near, r.net, r.net]
  return (
    <nav className="bc-steps" aria-label="Screening stages">
      {stages.map((s, i) => (
        <Button
          key={s}
          variant="ghost"
          className="grid h-auto min-w-0 content-center justify-items-center gap-px rounded-none px-1 py-1.5"
          aria-label={'Step ' + (i + 1) + ' · ' + names[i]}
          aria-current={settings.stage === s ? 'step' : undefined}
          onClick={() => go(s)}
        >
          <span style={{ color: cssPictureColour(accents[i]) }}>{tag(i)}</span>
          <strong>{names[i]}</strong>
          <small>
            {s === 'exclusions' ? '−' + formatNumber(r.parks + r.steep) + ' km²' : share(values[i], r.area)}
          </small>
        </Button>
      ))}
    </nav>
  )
}
type StoryProps = { result: Result; settings: Settings; go: (stage: Stage) => void }
export function Story({ result: r, settings: v, go }: StoryProps) {
  const i = stages.indexOf(v.stage)
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { height } = useElementSize(host)
  // Native scrolling advances the captions while the geography stays put.
  // Buttons and shared URLs use exactly the same six positions.
  useLayoutEffect(() => {
    if (host && height && Math.round(host.scrollTop / height) !== i) host.scrollTo(0, i * height)
  }, [host, height, i])
  const reach = v.resource === 'either' ? 'at least one resource' : v.resource
  const links = [
    [
      'One province, equal cells',
      km2(r.area) +
        ' fall inside the BC mainland and island outline, including lakes. ' +
        km2(r.area - r.unknown) +
        ' have complete data.',
    ],
    [
      'Wind at hub height',
      km2(r.windy) +
        ' average at least ' +
        v.wind.toFixed(1) +
        ' m/s at 100 m. A 1 km average can smooth out a windy ridge.',
    ],
    [
      'Annual solar yield',
      km2(r.sunny) +
        ' reach ' +
        formatNumber(v.solar) +
        ' kWh per kWp installed. The threshold uses the lower edge of each yield band.',
    ],
    [
      'Reach of the grid',
      km2(r.candidates) +
        ' meet the test for ' +
        reach +
        '. ' +
        km2(r.near) +
        ' also lie within ' +
        v.distance +
        ' km of a mapped line. Capacity is unknown.',
    ],
    [
      'Where limits apply',
      (v.parks ? 'BC protected lands remove ' + km2(r.parks) + '. ' : 'Protected lands stay in the screen. ') +
        (v.slope === ANY_SLOPE
          ? 'All slopes are included.'
          : 'Slopes of ' + v.slope + '° or more remove a further ' + km2(r.steep) + '.') +
        ' ' +
        km2(r.net) +
        ' remain.',
    ],
    [
      'Area passing the screen',
      r.net === 0
        ? 'No cells meet every selected limit. Try a longer reach or a lower resource minimum.'
        : v.resource === 'either'
          ? km2(r.netWind) +
            ' pass for wind and ' +
            km2(r.netSolar) +
            ' for solar. Counting the ' +
            km2(r.both) +
            ' that pass both just once leaves ' +
            km2(r.net) +
            '.'
          : km2(r.net) +
            ' pass the ' +
            v.resource +
            ' test, line reach and selected exclusions. Choose Either to include the second resource.',
    ],
  ]
  return (
    <div className="bc-story">
      <Button size="icon" variant="ghost" onClick={() => go(stages[i - 1])} disabled={!i} aria-label="Previous stage">
        <ArrowLeft />
      </Button>
      <div
        ref={setHost}
        className="bc-captions"
        aria-label="Scroll through the six stages"
        role="region"
        tabIndex={0}
        onScroll={(e) => {
          if (!height) return
          const j = Math.round(e.currentTarget.scrollTop / height)
          if (stages[j] && j !== i) go(stages[j])
        }}
      >
        {links.map(([title, body], index) => (
          <article key={title} aria-hidden={index !== i}>
            <h2>
              <span style={{ color: cssPictureColour(accents[index]) }}>{tag(index)} / 06</span> {title}
            </h2>
            <p>{body}</p>
          </article>
        ))}
      </div>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => go(stages[(i + 1) % 6])}
        aria-label={i === 5 ? 'Start from terrain' : 'Next stage'}
      >
        <span>{i === 5 ? 'Start from terrain' : 'Next'}</span>
        {i === 5 ? <RotateCcw /> : <ArrowRight />}
      </Button>
    </div>
  )
}

export function Legend({ result: r, settings: v }: Omit<StoryProps, 'go'>) {
  const keys: Record<Stage, string[][]> = {
    terrain: [
      ['#183b48', 'Lowland', '#5b7d84'],
      ['#8ed0c8', 'High country', '#dce7e3'],
    ],
    wind: [
      ['#986538', 'Below threshold', '#e2c7a8'],
      [accents[1], 'Wind ≥ ' + v.wind.toFixed(1) + ' m/s'],
    ],
    solar: [
      ['#994165', 'Below threshold', '#e8c0d0'],
      [accents[2], 'Solar ≥ ' + formatNumber(v.solar) + ' kWh/kWp'],
    ],
    lines: [
      ['#cef3ff', 'Transmission'],
      ['#326880', 'Within ' + v.distance + ' km', '#86b4c7'],
      [accents[3], 'Meets resource test'],
    ],
    exclusions: [
      ...(v.parks ? [['#fa815c', 'Protected']] : []),
      ...(v.slope === ANY_SLOPE ? [] : [[accents[4], 'Too steep']]),
      [accents[5], 'Remaining'],
    ],
    result: [
      ...(v.resource !== 'solar' ? [[accents[1], v.resource === 'either' ? 'Wind only' : 'Wind']] : []),
      ...(v.resource !== 'wind' ? [[accents[2], v.resource === 'either' ? 'Solar only' : 'Solar']] : []),
      ...(v.resource === 'either' ? [['#fffada', 'Both']] : []),
    ],
  }
  if (v.stage !== 'terrain' && r.unknown) keys[v.stage].push(['#969fa7', 'No data', '#aeb7bd'])
  return (
    <div className="bc-legend" aria-label="Current layer key">
      {keys[v.stage].map(([color, label, light]) => (
        <span key={label}>
          <i style={{ background: light ? `light-dark(${light}, ${color})` : cssPictureColour(color) }} />
          {label}
        </span>
      ))}
    </div>
  )
}

export function Cell({
  grid,
  result,
  cell,
  pg,
  close,
}: {
  grid: Grid
  result: Result
  cell: number
  pg: number
  close: () => void
}) {
  const [lng, lat] = centre(grid, cell)
  const b = result.bits[cell],
    pv = (grid.flags[cell] & PV) * 100
  const speed = grid.wind[cell],
    slope = grid.slope[cell]
  const unknown = !!(b & UNKNOWN)
  const cause = unknown
    ? 'Incomplete data'
    : !(b & result.resource)
      ? 'Below resource minimum'
      : !(b & NEAR)
        ? 'Beyond line reach'
        : b & PARK
          ? 'Inside protected lands'
          : b & STEEP
            ? 'At or above slope limit'
            : 'Passes this screen'
  const rows = [
    ['Wind at 100 m', speed === MISSING ? 'No data' : (speed / 10).toFixed(1) + ' m/s', WIND],
    ['Solar per year', pv ? formatNumber(pv) + '–' + formatNumber(pv + 100) + ' kWh/kWp' : 'No data', SOLAR],
    ['Nearest line', grid.reach[cell] > 1000 ? '>100 km' : '≤' + (grid.reach[cell] / 10).toFixed(1) + ' km', NEAR],
    ['Mean slope', slope === MISSING ? 'No data' : (slope / 2).toFixed(1) + '°', STEEP],
    ['BC protected', grid.flags[cell] & PROTECTED ? 'Inside' : 'Outside', PARK],
    ['Elevation', grid.metres[cell] === NO_HEIGHT ? 'No data' : formatNumber(grid.metres[cell]) + ' m', 0],
  ] as const
  return (
    <section className="bc-cell" aria-label="Grid cell inspection">
      <header>
        <div>
          <h2>{cell === pg ? 'Prince George' : 'Selected cell'}</h2>
          <p>
            {lat.toFixed(3)}° N · {Math.abs(lng).toFixed(3)}° W
          </p>
        </div>
        <Button size="icon-xs" touchSize="sm" variant="ghost" aria-label="Close cell inspection" onClick={close}>
          <X />
        </Button>
      </header>
      <dl>
        {rows.map(([label, value, mask]) => {
          const pass = mask === PARK || mask === STEEP ? !(b & mask) : !!(b & mask)
          const muted = unknown || !mask || ((mask === WIND || mask === SOLAR) && !(mask & result.resource))
          return (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value}
                <span
                  className={muted ? '' : pass ? 'yes' : 'no'}
                  aria-label={muted ? '' : pass ? 'Within limit' : 'Outside limit'}
                >
                  {muted ? '·' : pass ? '✓' : '×'}
                </span>
              </dd>
            </div>
          )
        })}
      </dl>
      <strong className={b & PASS ? 'yes' : 'bc-soft'}>{cause}</strong>
      <Link className="bc-link" to={diagramForPoint([lng, lat], cell === pg ? 'Prince George' : 'Screening cell', 500)}>
        Study this cell in Site diagram
      </Link>
    </section>
  )
}
