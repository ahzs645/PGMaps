import { useMemo } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { TreePine } from 'lucide-react'
import { equilibriumMoisture } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import { nearestOnLine, stationAlong, lineLength } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { Button } from '@/components/ui/button'
import { TabBar } from '@/components/ui/tab-bar'
import { clock, levelColors, type Point, type TwinSite } from './model'
import { EvidencePair } from './Overview'
import { Drill, LevelBadge, readingText, Section, Sources } from './parts'
import { sources } from './sources'
import { Clearance } from './SpanChart'
import { useTwin } from './store'
import { TallTrees } from './TallTrees.tsx'

/** Canadian fire weather index classes, as British Columbia names them. */
const dangerOf = (fwi: number) => (fwi >= 30 ? 'Extreme' : fwi >= 19 ? 'High' : fwi >= 9 ? 'Moderate' : 'Low')

export function VegetationPanel() {
  const { site, twin, time, live, go, vegetationTab: tab, setVegetationTab: setTab } = useTwin()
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
  const today = danger?.length
    ? danger.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a))
    : null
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
  const color = (metres: number) => (metres <= near ? levelColors.high : metres <= far ? levelColors.medium : '#4b5558')
  const front = site.conditions.find((item) => item.kind === 'fire')
  // The same limits as the condition, which are not the same at every place.
  const [near, far] = [(front?.rule.high ?? 1.5) * 1000, (front?.rule.medium ?? 8) * 1000]
  const pictured = site.conditions.find((item) => item.evidence)
  const clearance = twin.sites.flatMap((item) => item.conditions).find((item) => item.id === 'clearance')!
  const scanOf = (item: TwinSite) => item.lines.find((line) => line.supports?.profile)?.supports
  const supports = scanOf(site)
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
                <dd>
                  {today
                    ? `${dangerOf(today.fwi)}, ${today.fwi.toFixed(0)}`
                    : site.fire
                      ? 'Not held here'
                      : 'No fire here'}
                </dd>
              </div>
              <div>
                <dt>Fine fuel</dt>
                <dd>{moisture.toFixed(1)}% moisture</dd>
              </div>
              <div>
                <dt>{time > 0.05 ? 'Wind, forecast' : 'Wind'}</dt>
                <dd>{valueAt(station.wind, time).toFixed(0)} km/h</dd>
              </div>
              <div>
                <dt>Last rain</dt>
                <dd>{lastRain ? clock(site, lastRain[0], 'day') : 'none on record'}</dd>
              </div>
            </dl>
            {front && (
              <div className="tw-impact" data-level={live(front).level}>
                <h3>
                  Wildfire <Drill condition={front} />
                </h3>
                <b>
                  {readingText(live(front))} {front.readingOf}
                </b>
                <LevelBadge level={live(front).level} />
                {days.length > 0 && (
                  <>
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
                  </>
                )}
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
                <p className="tw-legend">
                  Red is within {near / 1000} km, amber within {far / 1000} km.
                </p>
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
        {tab === 'canopy' && !supports && (
          <>
            <p>No laser scan of the trees is held for this place. These two lines have one:</p>
            <ul className="tw-list">
              {twin.sites.filter(scanOf).map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => go({ site: item.id, condition: null, asset: null })}>
                    <TreePine size={14} aria-hidden="true" />
                    <span>
                      <b>{item.name}</b>
                      <small>{item.region}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === 'canopy' && supports && (
          <>
            <p>Measured by laser here. {supports.notes}</p>
            <TallTrees key={`${site.id}-trees`} supports={supports} />
            <Clearance key={site.id} supports={supports} />
            {site.id === clearance.site && (
              <Button
                size="sm"
                onClick={() => go({ page: 'session', site: clearance.site, condition: clearance.id, asset: null })}
              >
                Plan the trim, {clearance.place}
              </Button>
            )}
          </>
        )}
      </div>
      <Sources
        list={
          tab === 'canopy'
            ? supports
              ? [supports.source, sources.osm]
              : []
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
