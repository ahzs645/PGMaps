import { useState } from 'react'
import { clock, type TwinSite } from './model'
import { hoursFor, jobs, readingsAt, reasons, windowsFor, type JobId, type Reason } from './windows'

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
  const at = over ?? (start !== undefined && start >= 0 && start < HOURS ? Math.floor(start) : null)
  const shown = at === null ? null : hours[at]
  const read = at === null ? null : readingsAt(site, at)
  const covers = (time: number) => start !== undefined && time + 1 > start && time < start + needed
  const words = (time: number, length: number) =>
    `${clock(site, time, 'day')}, ${clock(site, time, 'hour')}, ${length} h`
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
          ? `${clock(site, shown.time)}: wind ${read.wind === null ? 'not known' : `${read.wind.toFixed(0)} km/h`}, rain ${read.rain === null ? 'not known' : `${read.rain.toFixed(1)} mm/h`}, ${read.sun > -6 ? 'light' : 'dark'}. ${shown.open ? 'Open.' : `Shut by ${[...shown.broken, ...shown.unknown.map((id) => `no ${id} reading`)].map((id) => id.toLowerCase()).join(' and ')}.`}`
          : `Limits: wind ${limit.wind} km/h, rain ${limit.rain} mm/h, daylight.`}
      </p>
      {windows.length ? (
        <div className="tw-windowpicks" role="group" aria-label="Gaps long enough">
          {windows.slice(0, 3).map((item, i) =>
            onPick ? (
              <button
                key={item.from}
                type="button"
                aria-pressed={start === item.from}
                onClick={() => onPick(item.from)}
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
        Example limits: use your own. The record has hourly wind only, so gusts and lightning must be checked on site.
      </p>
    </div>
  )
}
