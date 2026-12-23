import { useState } from 'react'
import { ArrowUp, ChevronDown } from 'lucide-react'
import { crossingShare, forecastTrust, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { cardinalDirection } from '@pgmaps/geo-toolkit/calculations/bearings'
import { Sparkline } from '@pgmaps/geo-toolkit/ui/sparkline'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { clock, levelWords, type TwinCondition, type TwinSite } from './model'
import { ConditionIcon, Dot, readingText, Section, Sources, OutlookChart } from './parts'
import { ForecastSection } from './ForecastPanel'
import { sources } from './sources'
import { useTwin } from './store'
import { jobIds, jobs, type JobId } from './windows'
import { WorkWindow } from './WorkWindow'

const weatherKinds = ['rain', 'river', 'wind', 'fuel', 'fire', 'slope', 'erosion']

export function windWords(site: TwinSite, time: number, station = site.stations[0]) {
  const [speed, from] = [valueAt(station.wind, time), valueAt(station.windFrom, time)]
  const rain = valueAt(station.rain, time)
  const air = rain > 4 ? 'Heavy rain' : rain > 0.2 ? 'Rain' : valueAt(station.humidity, time) < 35 ? 'Dry' : 'No rain'
  const wind = speed < 3 ? 'calm' : `wind ${speed.toFixed(0)} km/h from the ${compass[cardinalDirection(from, 8)]}`
  return `${air}, ${wind}`
}
const compass: Record<string, string> = {
  N: 'north',
  NE: 'north-east',
  E: 'east',
  SE: 'south-east',
  S: 'south',
  SW: 'south-west',
  W: 'west',
  NW: 'north-west',
}

/** The watch written as a statement the Ask page will run. */
export const watchStatement = (condition: TwinCondition) =>
  `watch ${condition.metric} at '${condition.asset}' ${condition.rule.direction} ${condition.rule.high}${condition.unit ? ` ${condition.unit}` : ''}`

export function WeatherPanel() {
  const { site, time, setTime, live } = useTwin()
  const [stationIndex, setStation] = useState(0)
  const station = site.stations[Math.min(stationIndex, site.stations.length - 1)]
  const watched = site.conditions.filter((item) => weatherKinds.includes(item.kind))
  const [open, setOpen] = useState<string | null>(null)
  const [job, setJob] = useState<JobId>('drone')
  const from = valueAt(station.windFrom, time)
  const window = (series: typeof station.temp) => Array.from({ length: 25 }, (_, i) => valueAt(series, time - 24 + i))
  const day = Array.from({ length: 24 }, (_, i) => valueAt(station.rain, Math.floor(time) - i)).reduce(
    (sum, value) => sum + value,
    0,
  )
  const strongest = Math.max(
    valueAt(station.wind, time),
    ...station.wind.filter(([at]) => at > time - 24 && at <= time + 0.01).map(([, value]) => value),
  )
  const tiles = [
    { name: 'Air', value: valueAt(station.temp, time).toFixed(0), unit: '°C', series: station.temp },
    { name: 'Humidity', value: valueAt(station.humidity, time).toFixed(0), unit: '%', series: station.humidity },
    { name: 'Wind', value: valueAt(station.wind, time).toFixed(0), unit: 'km/h', series: station.wind, from },
    { name: 'Strongest, 24 h', value: strongest.toFixed(0), unit: 'km/h' },
    { name: 'Rain', value: valueAt(station.rain, time).toFixed(1), unit: 'mm/h', series: station.rain },
    { name: 'Rain, 24 h', value: day.toFixed(0), unit: 'mm' },
  ]
  return (
    <>
      <h2>Weather</h2>
      <p className="tw-place">{windWords(site, time, station)}</p>
      <Section title="Station">
        <StyledSelect
          aria-label="Weather station"
          value={String(site.stations.indexOf(station))}
          onValueChange={(value) => setStation(Number(value))}
        >
          {site.stations.map((item, i) => (
            <option key={item.id} value={String(i)}>
              {item.name}
            </option>
          ))}
        </StyledSelect>
        <ul className="tw-tiles">
          {tiles.map((tile) => (
            <li key={tile.name}>
              <span>{tile.name}</span>
              <strong>
                {tile.value} <small>{tile.unit}</small>
                {tile.from !== undefined && (
                  <ArrowUp
                    size={14}
                    style={{ transform: `rotate(${tile.from + 180}deg)` }}
                    aria-label={`from ${Math.round(tile.from)} degrees`}
                  />
                )}
              </strong>
              {tile.series ? <Sparkline values={window(tile.series)} width={84} /> : <span />}
            </li>
          ))}
        </ul>
        <p className="tw-legend">
          <span className="tw-prov">{time > 0.05 ? 'Forecast' : 'Measured'}</span>{' '}
          {time > 0.05
            ? `for ${station.name}. Up to now it is what the station recorded.`
            : `at ${station.name}, station ${station.id}. After now it is the forecast that was out by then.`}{' '}
          Lightning is in neither.
        </p>
      </Section>
      <ForecastSection station={station} />
      <Section title="Asset exposure" detail={`${watched.length} watches`}>
        <ul className="tw-list">
          {watched.map((condition) => {
            const item = live(condition)
            const expanded = open === condition.id
            return (
              <li key={condition.id}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : condition.id)}>
                  <ConditionIcon kind={condition.kind} />
                  <span>
                    <b>{condition.name}</b>
                    <small>{condition.place}</small>
                  </span>
                  <span className="tw-right">
                    <b>{readingText(item)}</b>
                    <small>
                      <Dot level={item.level} /> {levelWords[item.level]}
                    </small>
                  </span>
                  <ChevronDown size={13} style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
                </button>
                {expanded && <Watch condition={condition} />}
              </li>
            )
          })}
        </ul>
      </Section>
      <Section title="When crews can work" detail="next 48 h">
        <StyledSelect aria-label="Kind of work" value={job} onValueChange={(value) => setJob(value as JobId)}>
          {jobIds.map((id) => (
            <option key={id} value={id}>
              {jobs[id].name}
            </option>
          ))}
        </StyledSelect>
        <WorkWindow site={site} job={job} needed={2} start={time} onPick={setTime} />
      </Section>
      <Sources list={[sources.weather]} />
    </>
  )
}

function Watch({ condition }: { condition: TwinCondition }) {
  const { site, time, live, go, setTime, happened } = useTwin()
  const item = live(condition)
  const chance = (days: number) => {
    if (days * 24 > site.end + 24 || !condition.members.length) return null
    return crossingShare(condition.members, condition.rule, 0, days * 24)
  }
  return (
    <div className="tw-watch">
      <OutlookChart
        label={condition.readingOf}
        series={item.series}
        compare={happened ? condition.recorded : undefined}
        unit={condition.unit}
        formatValue={(value) => value.toFixed(condition.digits)}
        time={time}
        now={0}
        threshold={{ value: condition.rule.high, label: condition.thresholdLabel }}
        formatTime={(at) => clock(site, at)}
        onTimeChange={setTime}
      />
      <ul className="tw-chances">
        {[1, 3, 7, 30, 90].map((days) => {
          const value = chance(days)
          return (
            <li key={days}>
              <small>{days === 1 ? '1 day' : `${days} days`}</small>
              <b>{value === null ? '–' : `${Math.round(Math.min(0.97, Math.max(0.02, value)) * 100)}%`}</b>
              <small>{value === null ? 'no basis' : `trust ${forecastTrust(days * 24).toLowerCase()}`}</small>
            </li>
          )
        })}
      </ul>
      <p>{condition.recommendation.Operations}</p>
      <code>{watchStatement(condition)}</code>
      <div className="tw-foot">
        <Button size="xs" variant="outline" onClick={() => go({ page: 'ask', condition: null, site: site.id })}>
          Explain
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={item.crossing === null}
          onClick={() => item.crossing !== null && setTime(item.crossing)}
        >
          Show crossing time
        </Button>
        <Button size="xs" variant="ghost" onClick={() => go({ page: 'control', condition: condition.id, asset: null })}>
          Open in mission control
        </Button>
      </div>
    </div>
  )
}
