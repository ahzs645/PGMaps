/** Hours when a job could go ahead, on the station's own record and the sun, against limits set by hand. */
import { sunPosition } from '@pgmaps/geo-toolkit/calculations/astronomy'
import { workHours, workWindows, type WorkHour, type WorkLimit } from '@pgmaps/geo-toolkit/calculations/work-window'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import type { ConditionKind, Station, TwinSite } from './model'

export const jobIds = ['drone', 'bucket', 'dig', 'walk', 'visit'] as const
export type JobId = (typeof jobIds)[number]
export interface Job {
  name: string
  /** km/h, hourly mean. */
  wind: number
  /** Millimetres in an hour. */
  rain: number
  /** It can be done in the dark. */
  night?: boolean
}
/** Example limits. A company has its own, by machine and by voltage. */
export const jobs: Record<JobId, Job> = {
  drone: { name: 'Small drone', wind: 36, rain: 1 },
  bucket: { name: 'Bucket truck', wind: 40, rain: 2 },
  dig: { name: 'Digging and rock work', wind: 60, rain: 5 },
  walk: { name: 'Work on foot', wind: 60, rain: 3 },
  // Driving somewhere to stop a thing or to look from the truck does not wait for a dry day.
  visit: { name: 'Visit by road', wind: 80, rain: 20, night: true },
}
export const jobFor = (kind: ConditionKind): JobId =>
  kind === 'clearance' || kind === 'wind' || kind === 'fuel' || kind === 'fire'
    ? 'bucket'
    : kind === 'slope' || kind === 'erosion'
      ? 'walk'
      : 'visit'

export const reasons = { wind: 'Wind', rain: 'Rain', dark: 'Dark' } as const
export type Reason = keyof typeof reasons

const last = (station: Station) => station.wind[station.wind.length - 1][0]
export function readingsAt(site: TwinSite, time: number, station = site.stations[0]) {
  const covered = time + 1 <= last(station) && time >= station.wind[0][0]
  // An hour is as good as its worse end.
  const worst = (series: Station['wind']) => Math.max(valueAt(series, time), valueAt(series, time + 1))
  const [lng, lat] = site.center
  const sun = (at: number) => sunPosition(new Date(site.now + at * 3_600_000), lat, lng).altitude
  return {
    wind: covered ? worst(station.wind) : null,
    rain: covered ? worst(station.rain) : null,
    /** Lowest the sun stands in the hour, degrees. */
    sun: Math.min(sun(time), sun(time + 1)),
  }
}
export function hoursFor(site: TwinSite, job: JobId, from = 0, count = 48): WorkHour[] {
  const { wind, rain, night } = jobs[job]
  const cache = new Map<number, ReturnType<typeof readingsAt>>()
  const read = (time: number) => {
    let value = cache.get(time)
    if (!value) cache.set(time, (value = readingsAt(site, time)))
    return value
  }
  const limits: WorkLimit[] = [
    { id: 'wind', label: 'wind', value: (time) => read(time).wind, max: wind },
    { id: 'rain', label: 'rain', value: (time) => read(time).rain, max: rain },
    // Civil twilight: light enough to work without lamps.
    { id: 'dark', label: 'dark', value: (time) => read(time).sun, min: night ? -90 : -6 },
  ]
  return workHours(from, count, limits)
}
/** What shuts a job between two times: the reasons, in words, of every hour it is out. Empty when nothing does. */
export function shutBy(site: TwinSite, job: JobId, start: number, minutes: number): string[] {
  const hours = hoursFor(site, job, start, Math.max(1, Math.ceil(minutes / 60)))
  const ids = new Set(hours.flatMap((hour) => [...hour.broken, ...hour.unknown.map((id) => `no ${id} reading`)]))
  return [...ids].map((id) => id.toLowerCase())
}
/**
 * The job a mission is, for its limits. An approved plan says its own. Without one a crew goes to look or to stop
 * something, on foot or from the truck; one sent to a place with no condition goes to uncover a pipe.
 */
export function jobOf(
  kind: 'drone' | 'crew' | 'satellite',
  crew: string,
  condition?: ConditionKind,
  planned?: JobId,
): JobId {
  if (kind === 'drone') return 'drone'
  if (/bucket/i.test(crew)) return 'bucket'
  if (planned) return planned
  if (!condition) return 'dig'
  const usual = jobFor(condition)
  return usual === 'bucket' ? 'walk' : usual
}
export const windowsFor = (site: TwinSite, job: JobId, needed: number, from = 0, count = 48) =>
  workWindows(hoursFor(site, job, from, count), Math.max(1, Math.ceil(needed)))
