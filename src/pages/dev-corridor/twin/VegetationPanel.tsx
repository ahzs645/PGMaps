import { useMemo, useRef, useState } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { equilibriumMoisture } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import { nearestOnLine, stationAlong, lineLength } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { useElementSize } from '@/hooks/useElementSize'
import { Button } from '@/components/ui/button'
import { TabBar } from '@/components/ui/tab-bar'
import { study } from '../surveys'
import { clock, levelColors, type Point } from './model'
import { EvidencePair } from './Overview'
import { LevelBadge, readingText, Section, Sources } from './parts'
import { sources } from './sources'
import { useTwin } from './store'

type Tab = 'fire' | 'green' | 'canopy'

/** Canadian fire weather index classes, as British Columbia names them. */
const dangerOf = (fwi: number) => (fwi >= 30 ? 'Extreme' : fwi >= 19 ? 'High' : fwi >= 9 ? 'Moderate' : 'Low')

export function VegetationPanel() {
  const { site, twin, time, live, go } = useTwin()
  const [tab, setTab] = useState<Tab>('fire')
  const station = site.stations[0]
  const moisture = equilibriumMoisture(valueAt(station.temp, time), valueAt(station.humidity, time))
  const lastRain = [...station.rain].reverse().find(([at, value]) => at <= time && value >= 0.5)
  const danger = site.fire?.danger
  // One value a day: the day's last pass with a fire weather index.
  const days = useMemo(() => {
    const out = new Map<string, { label: string; time: number; fwi: number }>()
    for (const row of danger ?? [])
      out.set(clock(site, row.time, 'date'), { label: clock(site, row.time, 'day'), time: row.time, fwi: row.fwi })
    return [...out.values()]
  }, [danger, site])
  const today = danger?.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a))
  const hour = Math.round(time * 2) / 2
  const spans = useMemo(() => {
    if (!site.fire) return []
    const ring = site.fire.outlineAt(hour)
    return site.lines
      .filter((line) => line.asset)
      .map((line) => {
        const total = lineLength(line.path)
        const parts = Array.from({ length: 24 }, (_, i) => {
          const at = stationAlong(line.path, (total * (i + 0.5)) / 24)
          return {
            km: at.along / 1000,
            distance: inside(at.point as Point, ring) ? 0 : nearestOnLine(at.point, ring).distance,
          }
        })
        return { line, parts, nearest: parts.reduce((a, b) => (b.distance < a.distance ? b : a)) }
      })
      .sort((a, b) => a.nearest.distance - b.nearest.distance)
  }, [site, hour])
  const color = (metres: number) =>
    metres <= 1500 ? levelColors.high : metres <= 8000 ? levelColors.medium : '#4b5558'
  const pictured = site.conditions.find((item) => item.evidence)
  const clearance = twin.sites.flatMap((item) => item.conditions).find((item) => item.kind === 'clearance')!
  const front = site.conditions.find((item) => item.kind === 'fire')
  return (
    <>
      <h2>Vegetation and wildfire</h2>
      <p className="tw-place">
        {site.name}, {clock(site, time)}
      </p>
      <TabBar
        label="Vegetation view"
        idPrefix="vegetation"
        stretch
        value={tab}
        onChange={setTab}
        options={[
          { value: 'fire', label: 'Fire risk' },
          { value: 'green', label: 'Greenness' },
          { value: 'canopy', label: 'Canopy' },
        ]}
      />
      <div role="tabpanel" id={`vegetation-panel-${tab}`}>
        {tab === 'fire' && (
          <>
            <dl className="tw-facts">
              <div>
                <dt>Fire danger</dt>
                <dd>{today ? `${dangerOf(today.fwi)}, ${today.fwi.toFixed(0)}` : 'No fire here'}</dd>
              </div>
              <div>
                <dt>Fine fuel</dt>
                <dd>{moisture.toFixed(1)}% moisture</dd>
              </div>
              <div>
                <dt>Wind</dt>
                <dd>{valueAt(station.wind, time).toFixed(0)} km/h</dd>
              </div>
              <div>
                <dt>Last rain</dt>
                <dd>{lastRain ? clock(site, lastRain[0], 'day') : 'none on record'}</dd>
              </div>
            </dl>
            {front && (
              <div className="tw-impact" data-level={live(front).level}>
                <h3>Wildfire</h3>
                <b>
                  {readingText(live(front))} {front.readingOf}
                </b>
                <LevelBadge level={live(front).level} />
                <div
                  className="tw-days"
                  role="img"
                  aria-label={days.map((day) => `${day.label}: ${day.fwi.toFixed(0)}`).join(', ')}
                >
                  {days.map((day) => (
                    <span
                      key={day.time}
                      className={Math.abs(day.time - time) < 12 ? 'is-on' : ''}
                      title={`Fire weather index ${day.fwi.toFixed(0)}`}
                    >
                      <b>{day.fwi.toFixed(0)}</b>
                      <i style={{ height: 6 + (day.fwi / 60) * 44 }} />
                      <small>{day.label.replace('.', '').split(' ').pop()}</small>
                    </span>
                  ))}
                </div>
                <small>
                  Fire weather index by day in August, at the hotspots, from the Canadian Wildland Fire Information
                  System
                </small>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => go({ page: 'control', condition: front.id, asset: null })}
                >
                  Open the condition
                </Button>
              </div>
            )}
            {spans.length > 0 && (
              <Section title="Corridor watch" detail="fire edge to each stretch">
                {spans.map(({ line, parts, nearest }) => (
                  <div key={line.id} className="tw-strip">
                    <span>
                      <b>{line.name}</b>
                      <small>
                        {nearest.distance < 1 ? 'fire on the line' : `${(nearest.distance / 1000).toFixed(1)} km`}, km{' '}
                        {nearest.km.toFixed(0)}
                      </small>
                    </span>
                    <div
                      role="img"
                      aria-label={`${line.name}: nearest stretch km ${nearest.km.toFixed(0)}, ${(nearest.distance / 1000).toFixed(1)} km from the fire`}
                    >
                      {parts.map((part) => (
                        <i
                          key={part.km}
                          style={{ background: color(part.distance) }}
                          title={`km ${part.km.toFixed(0)}: ${(part.distance / 1000).toFixed(1)} km`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                <p className="tw-legend">Red is within 1.5 km, amber within 8 km.</p>
              </Section>
            )}
          </>
        )}
        {tab === 'green' &&
          (pictured ? (
            <>
              <p>
                The same ground from Sentinel-2 in two summers or seasons. Fresh soil and burned forest show as brown
                and grey.
              </p>
              <EvidencePair condition={pictured} />
              <p>
                {pictured.name}, {pictured.place}
              </p>
            </>
          ) : (
            <p>There is no picture pair for this place.</p>
          ))}
        {tab === 'canopy' && (
          <>
            <p>Wires and trees measured by laser on the surveyed line west of Prince George, July 2024.</p>
            <Clearance />
            <Button size="sm" onClick={() => go({ page: 'session', condition: clearance.id, asset: null })}>
              Trim now
            </Button>
          </>
        )}
      </div>
      <Sources
        list={
          tab === 'canopy'
            ? [sources.lidar, sources.osm]
            : tab === 'green'
              ? [sources.sentinel]
              : [sources.weather, sources.hotspots]
        }
      />
    </>
  )
}

function inside([x, y]: Point, ring: readonly Point[]) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[x1, y1], [x2, y2]] = [ring[i], ring[j]]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit
  }
  return hit
}

/** The four scanned spans side by side: the middle wire, the trees under it and the 6 m envelope. */
export function Clearance() {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box, { initial: { width: 320, height: 190 } })
  const height = 190
  const least = study.spans.map((span) => Math.min(...span.gaps.flatMap((gap) => (gap ? [gap.gap] : []))))
  const [index, setIndex] = useState(least.indexOf(Math.min(...least)))
  const [hover, setHover] = useState<number | null>(null)
  const span = study.spans[index]
  const band = span.bands[1]
  const wire = (t: number) => wireElevation(band.start, band.end, band.sag, t)
  const ground = span.ground
    .map((z, i) => ({ t: i / (span.ground.length - 1), z }))
    .filter((row): row is { t: number; z: number } => row.z !== null)
  const trees = span.gaps.filter((gap) => gap !== null)
  const low = Math.min(...ground.map((row) => row.z)) - 1
  const high = Math.max(band.start, band.end) + 2
  const x = (t: number) => 4 + t * (width - 8)
  const y = (z: number) => 6 + (1 - (z - low) / (high - low)) * (height - 12)
  const curve = (drop: number) =>
    Array.from(
      { length: 41 },
      (_, i) => `${i ? 'L' : 'M'}${x(i / 40).toFixed(1)} ${y(wire(i / 40) - drop).toFixed(1)}`,
    ).join('')
  const tight = trees.reduce((a, b) => (b.gap < a.gap ? b : a))
  const read = hover === null ? tight : trees.reduce((a, b) => (Math.abs(b.t - hover) < Math.abs(a.t - hover) ? b : a))
  return (
    <Section title="Clearance profile" detail="measured">
      <div className="tw-spanpick" role="group" aria-label="Span">
        {least.map((gap, i) => (
          <button key={i} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>
            Span {i + 1}
            <small>{gap.toFixed(1)} m</small>
          </button>
        ))}
      </div>
      <div
        ref={box}
        className="tw-cross"
        style={{ height }}
        onPointerMove={(event) => {
          const { left, width: wide } = event.currentTarget.getBoundingClientRect()
          setHover((event.clientX - left) / wide)
        }}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Span ${index + 1}: least clearance ${tight.gap.toFixed(1)} m between the wire and the tallest tree`}
        >
          <path
            d={`${curve(0)}${Array.from({ length: 41 }, (_, i) => `L${x(1 - i / 40).toFixed(1)} ${y(wire(1 - i / 40) - 6).toFixed(1)}`).join('')}Z`}
            fill="#ff5a4d"
            opacity={0.14}
          />
          <path d={curve(6)} fill="none" stroke="#ff5a4d" strokeDasharray="2 4" />
          <path
            d={`M${ground.map((row) => `${x(row.t).toFixed(1)} ${y(row.z).toFixed(1)}`).join('L')}L${x(1)} ${height}L${x(0)} ${height}Z`}
            fill="#2a2d2c"
          />
          {trees.map((tree) => {
            const base = valueAt(
              ground.map((row) => [row.t, row.z] as const),
              tree.t,
            )
            // A crown drawn from the measured top down to the ground.
            return (
              <g key={tree.t} fill="#7fb07a">
                <path d={`M${x(tree.t)} ${y(tree.z)}V${y(base)}`} stroke="#4c6b4a" />
                <circle cx={x(tree.t)} cy={y(tree.z)} r={3} opacity={0.95} />
                <circle cx={x(tree.t) - 2.5} cy={y(tree.z) + 5} r={3.4} opacity={0.6} />
                <circle cx={x(tree.t) + 2.5} cy={y(tree.z) + 7} r={3.4} opacity={0.6} />
              </g>
            )
          })}
          <path d={curve(0)} fill="none" stroke="#fff6de" strokeWidth={2} />
          <path d={`M${x(read.t)} ${y(read.z)}V${y(read.z + read.gap)}`} stroke="#fff" strokeWidth={1.4} />
        </svg>
      </div>
      <p className="tw-legend">
        {hover === null ? 'Tightest point' : `${Math.round(read.t * 100)}% along`}: {read.gap.toFixed(1)} m from the
        wire to the tallest return. The red band is a 6 m envelope, an example value. Tree stems are drawn for reading,
        not scanned.
      </p>
    </Section>
  )
}
