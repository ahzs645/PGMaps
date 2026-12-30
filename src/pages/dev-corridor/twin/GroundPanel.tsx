import { FigureMenu } from '@/components/FigureMenu'
import { sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { useMemo, useState } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { Button } from '@/components/ui/button'
import { TabBar } from '@/components/ui/tab-bar'
import { StyledSelect } from '@/components/ui/styled-select'
import { classes, classOf, cellAt, cellWater, groundValue, useGround, type Ground } from './ground'
import { slopeSafety, soil, soilWater } from './models'
import type { MapRef } from '@/components/ui/map'
import { clock, lineOf, type Point } from './model'
import { Dot, Drill, readingText, Section, Sources } from './parts'
import { sources } from './sources'
import { useTwin, type GroundTab } from './store'

const tabs: { value: GroundTab; label: string }[] = [
  { value: 'water', label: 'Saturation' },
  { value: 'stability', label: 'Stability' },
  { value: 'slope', label: 'Slope' },
]
const about: Record<GroundTab, string> = {
  water: 'Share of the soil pores filled: rain at the stations, drained over time, more in hollows and less on spurs.',
  stability: `Strength over load of a long slope, ${soil.depth} m of soil at ${soil.cohesion} kPa and ${soil.friction}°. Assumed soil, so read it as a ranking.`,
  slope: 'Steepness from the terrain tiles.',
}
const written = (tab: GroundTab, value: number) =>
  tab === 'slope'
    ? `${value.toFixed(0)}°`
    : tab === 'water'
      ? `${value.toFixed(0)}%`
      : value > 9
        ? 'over 9'
        : value.toFixed(2)

export function GroundPanel({ map }: { map: MapRef | null }) {
  const { site, time, live, groundTab, setGroundTab, go, role, decisionOf, decide } = useTwin()
  const { ground, failed } = useGround(site)
  const hour = Math.round(time)
  const water = useMemo(() => valueAt(soilWater(site.stations, 75), hour), [site, hour])
  const lines = site.lines.filter((line) => line.asset)
  const [chosenLine, setLine] = useState('')
  const line = lines.find((item) => item.id === chosenLine) ?? lines[0]
  const [station, setStation] = useState<number | null>(null)

  const shares = useMemo(() => {
    if (!ground) return []
    const counts = classes[groundTab].map(() => 0)
    let total = 0
    ground.inside.forEach((inside, i) => {
      if (!inside || !Number.isFinite(ground.slope[i])) return
      counts[classOf(groundTab, groundValue(ground, i, groundTab, water))] += 1
      total += 1
    })
    return counts.map((count) => count / total)
  }, [ground, groundTab, water])

  // Every 250 m of the line, worst first, one to a kilometre.
  const ranked = useMemo(() => {
    if (!ground || !line) return []
    const all: { km: number; value: number; point: Point }[] = []
    for (let metres = 0; ; metres += 250) {
      const at = stationAlong(line.path, metres)
      const cell = cellAt(ground, at.point)
      if (cell !== null && ground.inside[cell])
        all.push({ km: metres / 1000, value: groundValue(ground, cell, groundTab, water), point: at.point as Point })
      if (at.along < metres - 1) break
    }
    all.sort((a, b) => (groundTab === 'stability' ? a.value - b.value : b.value - a.value))
    const out: typeof all = []
    for (const row of all) if (out.length < 6 && out.every((item) => Math.abs(item.km - row.km) >= 1)) out.push(row)
    return out
  }, [ground, line, groundTab, water])
  const place = ranked.find((row) => row.km === station) ?? ranked[0]
  const grounds = site.conditions.filter((item) => ['slope', 'erosion', 'digging', 'rupture'].includes(item.kind))
  const linked = grounds.find((item) => lineOf(site, item.asset) === line) ?? grounds[0]
  const measured = site.conditions.find((item) => item.kind === 'slope')
  return (
    <>
      <h2>Ground</h2>
      <p className="tw-place">
        {site.name}, {clock(site, time)}
      </p>
      <TabBar label="Ground view" idPrefix="ground" stretch value={groundTab} onChange={setGroundTab} options={tabs} />
      <div role="tabpanel" id={`ground-panel-${groundTab}`}>
        <p>{about[groundTab]}</p>
        {failed && <p role="alert">The terrain tiles did not load, so there is no ground view.</p>}
        {!ground && !failed && <p role="status">Reading the terrain…</p>}
        {ground && (
          <>
            <ul className="tw-classes">
              {classes[groundTab].map((item, i) => (
                <li key={item.label}>
                  <i style={{ background: item.color }} />
                  <span>{item.label}</span>
                  <small>{item.note}</small>
                  <b>{((shares[i] ?? 0) * 100).toFixed(shares[i] < 0.1 ? 1 : 0)}%</b>
                </li>
              ))}
            </ul>
            <Section title="Exposure along the line" detail={`cells ${Math.round(ground.cellM)} m wide`}>
              {lines.length > 1 && (
                <StyledSelect aria-label="Line" value={line.id} onValueChange={setLine}>
                  {lines.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </StyledSelect>
              )}
              <ul className="tw-list">
                {ranked.map((row) => (
                  <li key={row.km}>
                    <button
                      type="button"
                      aria-pressed={row === place}
                      onClick={() => {
                        setStation(row.km)
                        map?.easeTo({ center: row.point, zoom: Math.max(map.getZoom(), 14), duration: 900 })
                      }}
                    >
                      <i
                        className="tw-dot"
                        style={{ background: classes[groundTab][classOf(groundTab, row.value)].color }}
                      />
                      <span>
                        <b>
                          {line.name}, km {row.km.toFixed(1)}
                        </b>
                      </span>
                      <span className="tw-right">
                        <b>{written(groundTab, row.value)}</b>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
            {place && (
              <CrossSection
                ground={ground}
                line={line.path}
                km={place.km}
                water={water}
                name={line.name}
                buried={line.kind === 'pipe'}
              />
            )}
          </>
        )}
      </div>
      {measured && ground && (
        <p className="tw-muted">
          The slope condition at {measured.place} reads {readingText(live(measured))}. It is measured over 60 m, so it
          is steeper and weaker there than these {Math.round(ground.cellM)} m cells. Use this list to rank places, and
          the condition for the place itself.
        </p>
      )}
      {linked && (
        <Section title="Linked condition">
          <ul className="tw-list">
            <li>
              <button type="button" onClick={() => go({ page: 'control', condition: linked.id, asset: null })}>
                <Dot level={live(linked).level} />
                <span>
                  <b>
                    {linked.name} <Drill condition={linked} />
                  </b>
                  <small>{linked.place}</small>
                </span>
                <span className="tw-right">
                  <b>{readingText(live(linked))}</b>
                </span>
              </button>
            </li>
          </ul>
          <p>
            {role}: {linked.recommendation[role]}
          </p>
          {decisionOf(linked.id) === 'open' && (
            <Button size="xs" variant="ghost" onClick={() => decide(linked.id, 'acknowledged')}>
              Acknowledge
            </Button>
          )}
        </Section>
      )}
      <Sources list={[sources.terrain, sources.weather]} />
      <p className="tw-muted">Ground movement needs radar pairs, which this replay does not have.</p>
    </>
  )
}

/** The ground 400 m either side of the pipe, with the assumed soil, the water in it and the pipe. */
function CrossSection({
  ground,
  line,
  km,
  water,
  name,
  buried,
}: {
  ground: Ground
  line: readonly Point[]
  km: number
  water: number
  name: string
  /** A pipe, not a power line. */
  buried: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const points = useMemo(() => {
    const at = stationAlong(line, km * 1000)
    const across = ((at.bearing + 90) * Math.PI) / 180
    return Array.from({ length: 33 }, (_, i) => {
      const metres = (i - 16) * 25
      const point: Point = [
        at.point[0] + (Math.sin(across) * metres) / (111_320 * Math.cos((at.point[1] * Math.PI) / 180)),
        at.point[1] + (Math.cos(across) * metres) / 110_540,
      ]
      const cell = cellAt(ground, point)
      return { metres, z: cell === null ? NaN : ground.elevation[cell], cell }
    }).filter((row) => Number.isFinite(row.z))
  }, [ground, line, km])
  if (points.length < 5) return null
  const [low, high] = [Math.min(...points.map((row) => row.z)) - 14, Math.max(...points.map((row) => row.z)) + 4]
  // The soil is drawn three times its depth, or it would be a hairline.
  const thick = soil.depth * 3
  const read = points.reduce((a, b) => (Math.abs(b.metres - (hover ?? 0)) < Math.abs(a.metres - (hover ?? 0)) ? b : a))
  const cell = read.cell!
  const here = cellWater(ground, cell, water)
  const surface = (drop: number) => points.map((row) => ({ x: row.metres, y: row.z - drop }))
  const between = (upper: number, lower: number) =>
    points.map((row) => ({ x: row.metres, y: row.z - upper, to: row.z - lower }))
  const middle = points.reduce((a, b) => (Math.abs(b.metres) < Math.abs(a.metres) ? b : a))
  const mark = [{ x: 0, y: buried ? middle.z - 4 : middle.z }]
  const layers: Layer[] = [
    { kind: 'area', color: '#1d2021', points: surface(thick) },
    {
      kind: 'area',
      name: 'Assumed soil',
      span: 'three times its depth',
      color: '#7a6a4c',
      opacity: 0.75,
      points: between(0, thick),
    },
    {
      kind: 'area',
      name: 'Water in the soil',
      span: 'share of the soil filled',
      color: '#4f97cf',
      print: '#2563eb',
      opacity: 0.7,
      points: between(thick * (1 - here), thick),
    },
    { kind: 'line', name: 'Ground', color: '#ffffff', print: '#57534e', size: 1.4, points: surface(0) },
    {
      kind: 'dots',
      name: buried ? 'Pipe, depth not to scale' : 'The line, on the ground',
      color: '#ffc4d8',
      print: '#be185d',
      size: 5,
      points: mark,
    },
    { kind: 'dots', color: '#0c0c0c', size: 3, points: mark },
  ]
  const place = (metres: number) =>
    metres === 0 ? 'At the line' : `${Math.abs(metres)} m ${metres < 0 ? 'left' : 'right'}`
  return (
    <Section title="Cross-section" detail={`${name}, km ${km.toFixed(1)}`}>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: `Ground across ${name}, km ${km.toFixed(1)}`,
            xLabel: 'Offset from the line (m, left is negative)',
            unit: 'Elevation (m)',
            layers,
          })
        }
      >
        <CorridorPlot
          label={`Ground across ${name} at km ${km.toFixed(1)}, from ${Math.round(low + 14)} to ${Math.round(high - 4)} m`}
          layers={layers}
          x={[-400, 400]}
          y={[low, high]}
          height={150}
          inset={{ left: 0, right: 0, bottom: 18 }}
          xAxis={{
            ticks: [
              { value: -400, label: '400 m left', anchor: 'start' },
              { value: 400, label: '400 m right', anchor: 'end' },
            ],
          }}
          stops={points.map((row) => row.metres)}
          onCursor={setHover}
          describe={(at) => {
            const row = points.find((row) => row.metres === (at ?? middle.metres))!
            return `${place(row.metres)}: ${row.z.toFixed(0)} m up`
          }}
        />
      </FigureMenu>

      <p className="tw-legend">
        {hover === null ? 'At the line' : `${Math.abs(read.metres)} m ${read.metres < 0 ? 'left' : 'right'}`}:{' '}
        {read.z.toFixed(0)} m up, {ground.slope[cell].toFixed(0)}°, soil {(here * 100).toFixed(0)}% full, safety{' '}
        {written('stability', slopeSafety(ground.slope[cell], here))}
      </p>
      <p className="tw-muted">
        Brown is the assumed soil at three times its depth, blue the water in it.
        {buried && " The pipe's depth is not to scale."}
      </p>
    </Section>
  )
}
