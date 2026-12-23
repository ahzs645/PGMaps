import { useState } from 'react'
import { metresBetween } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { riskLevel, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { clock, formatReading, type TwinCondition, type TwinSite } from './model'
import { hoursFor, jobs, readingsAt, reasons, shutBy, windowsFor, type JobId, type Reason } from './windows'

const HOURS = 48
const rows = Object.keys(reasons) as Reason[]

/** The next two days hour by hour: what stands in a job's way, and the first gaps long enough for it. */
export function WorkWindow({
  site,
  job,
  needed,
  start,
  onPick,
}: {
  site: TwinSite
  job: JobId
  /** Hours the job takes. */
  needed: number
  /** Chosen start, hours from the replay's now. */
  start?: number
  onPick?: (time: number) => void
}) {
  const [over, setOver] = useState<number | null>(null)
  const hours = hoursFor(site, job, 0, HOURS)
  const windows = windowsFor(site, job, needed, 0, HOURS)
  const limit = jobs[job]
  const [station] = site.stations
  const away = `${Math.round(metresBetween(station.point, site.center) / 1000)} km`
  const at = over ?? (start !== undefined && start >= 0 && start < HOURS ? Math.floor(start) : null)
  const shown = at === null ? null : hours[at]
  const read = at === null ? null : readingsAt(site, at)
  const covers = (time: number) => start !== undefined && time + 1 > start && time < start + needed
  // A gap still open where the strip ends goes on for longer than it can show.
  const words = (time: number, length: number) =>
    `${clock(site, time, 'day')}, ${clock(site, time, 'hour')}, ${length} h${time + length >= HOURS ? ' or more' : ''}`
  return (
    <div className="tw-window" onPointerLeave={() => setOver(null)}>
      <div className="tw-windowrows" aria-hidden="true">
        {[...rows, 'go' as const].map((row) => (
          <div key={row} data-row={row}>
            <span>{row === 'go' ? 'Open' : reasons[row]}</span>
            <div>
              {hours.map((hour) => {
                const state =
                  row === 'go'
                    ? hour.open
                      ? 'open'
                      : 'shut'
                    : hour.unknown.includes(row)
                      ? 'unknown'
                      : hour.broken.includes(row)
                        ? 'over'
                        : 'ok'
                return (
                  <i
                    key={hour.time}
                    data-state={state}
                    data-on={(row === 'go' && covers(hour.time)) || undefined}
                    onPointerEnter={() => setOver(hour.time)}
                    onClick={() => onPick?.(hour.time)}
                  />
                )
              })}
            </div>
          </div>
        ))}
        <div className="tw-windowticks">
          <span />
          <div>
            {hours
              .filter((hour) => ['00', '24', '12'].includes(clock(site, hour.time, 'hour').slice(0, 2)))
              .map((hour) => (
                <small key={hour.time} style={{ left: `${(hour.time / HOURS) * 100}%` }}>
                  {clock(site, hour.time, 'hour').startsWith('12') ? '12:00' : clock(site, hour.time, 'day')}
                </small>
              ))}
          </div>
        </div>
      </div>
      <p className="tw-legend">
        {shown && read
          ? `${clock(site, shown.time)}: wind ${read.wind === null ? 'not known' : `up to ${read.wind.toFixed(0)} km/h`}, rain ${read.rain === null ? 'not known' : `up to ${read.rain.toFixed(1)} mm/h`}, ${read.sun > -6 ? 'light' : 'dark'}. ${shown.open ? 'Open.' : `Shut by ${[...shown.broken, ...shown.unknown.map((id) => `no ${id} reading`)].map((id) => id.toLowerCase()).join(' and ')}.`}`
          : `Point at an hour to see why it is open or shut.`}
      </p>
      {windows.length ? (
        <div className="tw-windowpicks" role="group" aria-label="Gaps long enough">
          {windows.slice(0, 3).map((item, i) =>
            onPick ? (
              <button
                key={item.from}
                type="button"
                aria-pressed={start === item.from}
                onClick={() => {
                  setOver(null)
                  onPick(item.from)
                }}
              >
                {i === 0 && <b>First gap </b>}
                {words(item.from, item.hours)}
              </button>
            ) : (
              <span key={item.from}>
                {i === 0 && <b>First gap </b>}
                {words(item.from, item.hours)}
              </span>
            ),
          )}
        </div>
      ) : (
        <p className="tw-warn">No gap of {Math.max(1, Math.ceil(needed))} h in the next two days for this job.</p>
      )}
      <p className="tw-legend">
        {limit.name}: up to {limit.wind} km/h of wind and {limit.rain} mm of rain an hour, in daylight. Example limits:
        use your own. Hours after now are the forecast for {station.name}, {away} from the middle of this place. They
        are hourly means, so gusts and lightning must be checked on site.
      </p>
    </div>
  )
}

/** What a crew should know before it is sent: hours past the job's limits, and a hazard it would stand in. */
export function GoingOut({
  site,
  job,
  start,
  minutes,
  condition,
}: {
  site: TwinSite
  job: JobId
  start: number
  minutes: number
  condition?: TwinCondition
}) {
  const shut = shutBy(site, job, start, minutes)
  const hours = Array.from({ length: Math.ceil(minutes / 60) + 1 }, (_, i) => start + i)
  const [station] = site.stations
  const [rain, wind] = [station.rain, station.wind].map((series) =>
    Math.max(...hours.map((hour) => valueAt(series, hour))),
  )
  const worst =
    condition && condition.rule.direction === 'below'
      ? Math.min(...hours.map((hour) => valueAt(condition.series, hour)))
      : Math.max(...hours.map((hour) => (condition ? valueAt(condition.series, hour) : 0)))
  // People on foot stand in these. A drone does not.
  const stands = condition && job !== 'drone' && ['slope', 'erosion', 'fire'].includes(condition.kind)
  const level = stands ? riskLevel(worst, condition.rule) : 'low'
  return (
    <>
      <p className={shut.length ? 'tw-warn' : 'tw-muted'}>
        {shut.length > 0 && `Past the limits for ${jobs[job].name.toLowerCase()}: ${shut.join(' and ')}. `}
        While it is out: rain up to {rain.toFixed(1)} mm/h, wind up to {wind.toFixed(0)} km/h at {station.name}.
      </p>
      {level !== 'low' && (
        <p className="tw-warn">
          The place itself is at {level} risk while they are there: {formatReading(condition!, worst)}{' '}
          {condition!.readingOf} ({condition!.thresholdLabel.toLowerCase()}). Open weather does not make it safe. Have
          it cleared by whoever is responsible for the hazard first.
        </p>
      )}
    </>
  )
}
