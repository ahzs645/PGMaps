import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { metresBetween, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import type { MapRef } from '@/components/ui/map'
import type { MapSketchController } from '@/components/ui/map-sketch'
import { SectionPlot, sectionFigure, SECTION_TIP, type Layer, type LayerPoint } from '@/lib/section'
import { historyChart, type HistoryOptions } from './historyChart'
import { fmt, type Annual, type FireSize, type Mode } from './model'
import { LossHistory } from './loss/History'
import type { Summary } from './loss/grid'

const ink = { text: '#abb6be' }
const historyHeight = 76
const measured = (n: number | null) => (n === null ? 'no record' : fmt(n) + ' ha')
function History({ onYear, ...options }: HistoryOptions & { onYear: (year: number) => void }) {
  const { series, fires, future } = options
  const chart = historyChart(options)
  if (!chart) return <p>No matching records. Check the selected filters.</p>
  const { title, layers, rules, figure } = chart
  const first = series[0].year,
    last = series[series.length - 1].year
  const top = Math.max(1, ...series.flatMap((v) => [v.primary ?? 0, v.secondary ?? 0]))
  const describe = (value: number) => {
    const entry = series[value - first]
    if (future) return 'FY' + value + ' · Early ' + fmt(entry.primary!) + ' MW · Late ' + fmt(entry.secondary!) + ' MW'
    return (
      value +
      ' · ' +
      measured(entry.primary) +
      (fires ? '' : ' gross · ' + measured(entry.secondary) + ' first planting')
    )
  }
  const stride = future ? 1 : last - first > 90 ? 25 : 15
  const ticks = series
    .filter((v) => (v.year - first) % stride === 0)
    .map((v) => ({ value: v.year, label: future ? '’' + String(v.year).slice(-2) : String(v.year) }))
  return (
    <FigureMenu build={figure}>
      <SectionPlot
        label={title}
        layers={layers}
        x={[first - 0.5, last + 0.5]}
        y={[0, top * 1.06]}
        inset={{ left: 15, right: 15, top: 2, bottom: 18 }}
        height={historyHeight}
        rules={rules}
        xAxis={{ ticks }}
        yAxis={{ ticks: [] }}
        ink={ink}
        stops={series.map((s) => s.year)}
        describe={(x) => (x === null ? title : describe(x))}
        tip={describe}
        tipClassName={SECTION_TIP}
        onSelect={onYear}
      />
    </FigureMenu>
  )
}
export function Timeline({
  loading,
  series,
  mode,
  sheet,
  perimeters = false,
  fireSize = '100',
  omitted,
  loss,
  year,
  from,
  to,
  onYear,
  playing,
  toggle,
}: {
  loading: boolean
  series: Annual[]
  mode: Mode
  sheet?: string
  perimeters?: boolean
  fireSize?: FireSize
  omitted: readonly string[]
  loss?: Summary | null
  year: number
  from: number
  to: number
  onYear: (year: number) => void
  playing: boolean
  toggle: () => void
}) {
  const annual = series[year - from]
  const harvest = mode === 'harvest'
  const future = mode === 'future'
  const label = future ? 'If all proceed' : harvest && sheet ? sheet : 'British Columbia'
  const chapters = future
    ? [2027, 2029, 2032, 2034]
    : harvest
      ? [1950, 1988, 2013, 2026]
      : mode === 'fires'
        ? perimeters
          ? [1917, 1958, 2017, 2023]
          : [1958, 2017, 2023, 2025]
        : [2001, 2010, 2020, 2025]
  return (
    <section className="rc-timeline" aria-label={future ? 'Power project timeline' : 'Forest history'}>
      <div className="rc-timebar">
        <Button size="icon" aria-label={playing ? 'Pause years' : 'Play years'} onClick={toggle}>
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous year"
          disabled={year === from}
          onClick={() => onYear(year - 1)}
        >
          <ChevronLeft size={15} />
        </Button>
        <strong>
          {future && 'FY'}
          {year}
        </strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next year"
          disabled={year === to}
          onClick={() => onYear(year + 1)}
        >
          <ChevronRight size={15} />
        </Button>
        <span className="rc-caption">
          {mode === 'loss' ? (year === 2000 ? 'Tree cover in 2000' : 'Tree cover loss through ' + year) : label}
        </span>
        <div className="rc-years">
          {chapters.map((y) => (
            <button
              type="button"
              key={y}
              aria-label={future ? 'FY' + y : undefined}
              aria-pressed={year === y}
              onClick={() => onYear(y)}
            >
              {future ? '’' + String(y).slice(-2) : y}
            </button>
          ))}
        </div>
      </div>
      {/* Fit the province to the final map height even if its register arrives after the map. */}
      {loading && !loss && <p style={{ paddingBottom: historyHeight }}>Loading timeline…</p>}
      {mode === 'loss' && loss && <LossHistory summary={loss} year={year} onYear={onYear} />}
      {annual && (
        <>
          {future ? (
            <p>
              <span>Early case · {fmt(annual.primary!)} MW</span>
              <span>Late case · {fmt(annual.secondary!)} MW</span>
            </p>
          ) : (
            <p>
              <span>
                {harvest ? 'Gross' : perimeters ? 'Perimeter areas' : 'Fire area'} · {measured(annual.primary)}
              </span>
              {harvest && <span>First planting · {measured(annual.secondary)}</span>}
              {year === 2026 && 'Partial year'}
            </p>
          )}
          <History
            series={series}
            year={year}
            onYear={onYear}
            label={label}
            fires={mode === 'fires'}
            fireSize={fireSize}
            omitted={omitted}
            perimeters={perimeters}
            future={future}
          />
        </>
      )}
      <input
        type="range"
        aria-label={future ? 'Fiscal year ending March' : 'History year'}
        min={from}
        max={to}
        value={year}
        onChange={(e) => onYear(Number(e.target.value))}
      />
    </section>
  )
}
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function SolarPlot({ name, values }: { name: string; values: number[] }) {
  const title = 'Monthly solar yield · ' + name
  const layers: Layer[] = [
    {
      kind: 'stems',
      color: '#f9ce69',
      print: '#a16207',
      size: 8,
      name: 'Potential',
      points: values.map((y, i) => ({ x: i + 1, y })),
    },
  ]
  const read = (i: number) => months[i - 1] + ' · ' + values[i - 1] + ' kWh/kWp'
  return (
    <FigureMenu
      build={() =>
        sectionFigure({
          title,
          description: 'NRCan · Fixed south-facing array tilted at latitude.',
          layers,
          unit: 'kWh/kWp',
          xLabel: 'Month',
        })
      }
    >
      <SectionPlot
        label={title}
        layers={layers}
        x={[0.35, 12.65]}
        y={[0, Math.max(...values) * 1.05]}
        height={86}
        inset={{ left: 6, right: 6, bottom: 18, top: 3 }}
        yAxis={{ ticks: [] }}
        ink={ink}
        xAxis={{ ticks: months.map((s, i) => ({ value: i + 1, label: s[0] })) }}
        stops={months.map((_, i) => i + 1)}
        describe={(x) => (x === null ? title : read(x))}
        tip={read}
        tipClassName={SECTION_TIP}
      />
    </FigureMenu>
  )
}

/** MapLibre returns exaggerated elevations and uses 0 for unloaded terrain. Keep both zero and missing samples blank. */
export function GroundProfile({
  map,
  terrain,
  sketch,
}: {
  map: MapRef | null
  terrain: boolean
  sketch: MapSketchController
}) {
  const { points, mode, shape } = sketch.state
  const [values, setValues] = useState<LayerPoint[]>([])
  const ready = shape === 'line' && mode === 'complete' && points.length >= 2
  useEffect(() => {
    if (!map || !ready || !terrain) return
    const read = () => {
      const distance = points.slice(1).reduce((total, p, i) => total + metresBetween(points[i], p), 0)
      const exaggeration = map.getTerrain()?.exaggeration ?? 1
      setValues(
        distance < 1
          ? []
          : Array.from({ length: 81 }, (_, i) => {
              const x = (distance * i) / 80
              const height = map.queryTerrainElevation(stationAlong(points, x).point)
              return { x, y: height && Number.isFinite(height) ? height / exaggeration : null }
            }),
      )
    }
    const next = requestAnimationFrame(read)
    map.on('idle', read)
    return () => {
      cancelAnimationFrame(next)
      map.off('idle', read)
    }
  }, [map, points, ready, terrain])
  if (!ready) return null
  if (!terrain) return <p className="rc-muted">Turn on 3D terrain for an elevation profile.</p>
  const heights = values.flatMap((p) => p.y ?? [])
  if (heights.length < 2) return <p className="rc-muted">No elevation profile available here.</p>
  const low = Math.min(...heights),
    high = Math.max(...heights)
  const climbing =
    heights.length === values.length
      ? heights.slice(1).reduce((total, value, i) => total + Math.max(0, value - heights[i]), 0)
      : undefined
  const last = values[values.length - 1],
    a = values[0].y,
    b = last.y
  const title = 'Terrain along the measurement'
  const description =
    '81 samples of visible Terrarium tiles. Missing or zero readings leave gaps. Distance and grade use a local horizontal plane.'
  const layers: Layer[] = [
    { kind: 'area', color: '#8ed1ec', opacity: 0.15, points: values },
    { kind: 'line', name: 'Elevation', size: 1.8, color: '#8ed1ec', print: '#0369a1', points: values },
  ]
  const read = (x: number) => {
    const y = values.find((p) => p.x === x)?.y
    return fmt(x) + ' m · ' + (y == null ? 'no elevation' : fmt(y) + ' m elevation')
  }
  return (
    <div className="rc-profile">
      <h3>Terrain profile</h3>
      <FigureMenu build={() => sectionFigure({ title, description, layers, unit: 'm', xLabel: 'Distance (m)' })}>
        <SectionPlot
          label={title}
          layers={layers}
          x={[0, last.x]}
          y={[low - 3, high + 3]}
          height={110}
          inset={{ left: 4, right: 4, bottom: 16, top: 6 }}
          yAxis={{ ticks: [] }}
          ink={ink}
          xAxis={{
            ticks: [
              { value: 0, label: '0' },
              { value: last.x, label: fmt(last.x) + ' m' },
            ],
          }}
          stops={values.map((p) => p.x)}
          onCursor={(x) => sketch.setCursor(x === null ? null : stationAlong(points, x).point)}
          describe={(x) => (x === null ? title : read(x))}
          tip={read}
          tipClassName={SECTION_TIP}
        />
      </FigureMenu>
      <p>
        {fmt(low)}–{fmt(high)} m elevation
      </p>
      {a != null && b != null && (
        <>
          <p>
            Start {fmt(a)} m · End {fmt(b)} m
          </p>
          <p>
            Rise {fmt(b - a)} m · Grade {fmt(((b - a) / last.x) * 100)}%
          </p>
          {climbing !== undefined && (
            <p>
              Climb {fmt(climbing)} m · Descent {fmt(Math.max(0, climbing - (b - a)))} m
            </p>
          )}
        </>
      )}
      <p className="rc-muted">{description}</p>
    </div>
  )
}
