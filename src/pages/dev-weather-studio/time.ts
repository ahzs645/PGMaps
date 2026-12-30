import type { ForecastRun } from './forecast/types'

export const HOUR = 3_600_000
export const REPLAY_START = 7
export type TimeZone = 'utc' | 'local'

export function dateLabel(time: number, zone: TimeZone, part: 'date' | 'hour' | 'short' | 'day' | 'full' = 'full') {
  const includeDate = part !== 'hour'
  const includeTime = part !== 'date' && part !== 'day'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone === 'utc' ? 'UTC' : undefined,
    ...(includeDate && {
      day: 'numeric',
      month: 'short',
      year: part === 'day' || part === 'short' ? undefined : 'numeric',
    }),
    ...(includeTime && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    ...(part === 'full' && { timeZoneName: 'short' }),
  }).format(time)
}

/** A daily satellite product has a UTC calendar date, without a pass time. */
export function timeLabel(time: number, zone: TimeZone, daily = false) {
  return daily ? dateLabel(time, 'utc', 'date') + ' UTC' : dateLabel(time, zone)
}

/** Resolve each source on its own time axis. A tie keeps the older frame. */
export function closest(times: readonly number[], target: number) {
  let index = -1
  let distance = Infinity
  for (let i = 0; i < times.length; i++) {
    const delta = Math.abs(times[i] - target)
    if (delta < distance) {
      index = i
      distance = delta
    }
  }
  return index
}

export function forecastIndex(run: Pick<ForecastRun, 'times' | 'stepHours'>, time: number) {
  const index = closest(run.times, time)
  return index >= 0 && Math.abs(run.times[index] - time) <= (run.stepHours * HOUR) / 2 ? index : -1
}

export function progressIndex(current: number, delta: number, length: number, loop: boolean) {
  if (length < 2) return 0
  return loop ? (current + delta + length) % length : Math.max(0, Math.min(length - 1, current + delta))
}

/** Downsample tick labels, never the input frames. */
export function tickIndexes(length: number, capacity: number, avoidCrowding = false) {
  const count = Math.min(length, Math.max(2, capacity))
  if (count < 2) return length ? [0] : []
  const indexes = Array.from({ length: count }, (_, i) => Math.round((i * (length - 1)) / (count - 1)))
  // The two end labels extend inward. Rounding a short scan sequence can
  // otherwise put their immediate neighbour almost on top of the date.
  if (!avoidCrowding || count < 3) return indexes
  const minimum = ((length - 1) * 1.25) / capacity
  return indexes.filter((i) => i === 0 || i === length - 1 || (i >= minimum && length - 1 - i >= minimum))
}

export type TimelineSeries = {
  times: readonly number[]
  /** Index to select before this layer has been scrubbed. */
  initial?: number
  /** Provider-selected time. For example, the current hour of a live run. */
  current?: number | null
}

/** Never preserve an invalid array offset when a rolling feed publishes a new time window. */
export function resolveTime({ times, initial = 0, current }: TimelineSeries, selected?: number) {
  const target = selected ?? current
  const index = target == null ? Math.max(-1, Math.min(initial, times.length - 1)) : closest(times, target)
  return { times, index, time: times[index] ?? null }
}

export function matchedForecast(
  run: Pick<ForecastRun, 'times' | 'stepHours'> | null,
  clock: string,
  index: number,
  time: number | null,
  replay: boolean,
  currentHour: number,
) {
  if (!run) return -1
  if (clock === 'forecast') return index
  // currentIndex marks the retrieval hour. A map left open across an hour
  // boundary should advance within the loaded run and stop at its horizon.
  if (clock === 'latest') return replay ? -1 : forecastIndex(run, currentHour)
  if (time != null) return forecastIndex(run, time)
  if (!replay && clock === 'cams') return forecastIndex(run, currentHour)
  return -1
}
