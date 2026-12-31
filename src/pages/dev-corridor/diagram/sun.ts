import {
  solarEvents,
  sunPosition,
  timeZoneOffsetMs,
  zonedClock,
  zonedTime,
  type SkyPosition,
} from '@pgmaps/geo-toolkit/calculations/astronomy'
import { pgZoneAt, PG_ZONE } from '@/lib/pgTime'
import type { Clock, Site, Style } from './model'

const minuteMs = 60_000
const pad = (v: number) => String(v).padStart(2, '0')
export const clockText = (minute: number) => pad(Math.floor(minute / 60)) + ':' + pad(minute % 60)
export const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
export const degrees = Math.PI / 180
export function monthDate(date: string, month: number, day: number) {
  const year = date.slice(0, 4)
  const last = new Date(Date.UTC(+year, month + 1, 0)).getUTCDate()
  return year + '-' + pad(month + 1) + '-' + pad(Math.min(day, last))
}
export function offsetText(hours: number) {
  const count = Math.round(Math.abs(hours) * 60)
  return 'UTC' + (hours < 0 ? '−' : '+') + pad(Math.floor(count / 60)) + ':' + pad(count % 60)
}

/** A civil date belongs to the site, independently of the visitor's computer. Manual DST is added once. */
export function solarDay(site: Site, clock: Clock) {
  const { date, offset, dst } = clock
  const { lat, lng } = site
  const wall = Date.parse(date + 'T00:00:00Z')
  const zone = site.zone === PG_ZONE ? pgZoneAt(wall + 12 * 3600000) : site.zone
  const shift = offset === null ? null : (offset + Number(dst)) * 3600000
  const local = (instant: Date) =>
    shift === null ? zonedClock(instant, zone).time : new Date(instant.getTime() + shift).toISOString().slice(11, 16)
  // Some zones change at midnight or even skip a civil date. Use the pre-transition
  // offset for a skipped minute, matching the forward adjustment of a local clock.
  function resolve(minute: number) {
    if (shift !== null) return new Date(wall + minute * minuteMs - shift)
    try {
      return zonedTime(date, clockText(minute), zone)
    } catch {
      const previous = timeZoneOffsetMs(new Date(wall - 24 * 3600000), zone)
      return new Date(wall + minute * minuteMs - previous)
    }
  }
  const noon = resolve(720)
  const actualDate = shift === null ? zonedClock(noon, zone).day : date
  const events = solarEvents(noon, lat, lng)
  const label = (instant: Date | null) => (instant ? local(instant) : '—')
  const evening = label(events.sunset),
    morning = label(events.sunrise)
  const noonMinute = minutes(local(events.solarNoon))
  const constant =
    shift !== null ||
    (local(new Date(+noon - 720 * minuteMs)) === '00:00' && local(new Date(+noon + 719 * minuteMs)) === '23:59')
  function at(minute: number) {
    const moment = constant ? new Date(+noon + (minute - 720) * minuteMs) : resolve(minute)
    const time = constant ? clockText(minute) : local(moment)
    return { ...sunPosition(moment, lat, lng), time, minute: minutes(time), moment }
  }
  const offsetAt = (instant: Date) => (shift ?? timeZoneOffsetMs(instant, zone)) / 3600000
  return { at, events, offsetAt, morning, evening, noonMinute, zone, actualDate }
}
export type SolarDay = ReturnType<typeof solarDay>
export type Sun = ReturnType<SolarDay['at']>

/** x east, y up, z south. The entire geographic scene, including the lamp, turns with the north correction. */
export function skyPoint({ altitude, azimuth }: SkyPosition, radius: number): [number, number, number] {
  const flat = radius * Math.cos(altitude * degrees)
  return [
    flat * Math.sin(azimuth * degrees),
    radius * Math.sin(altitude * degrees),
    -flat * Math.cos(azimuth * degrees),
  ]
}
export type SunSample = SkyPosition & { minute: number }
/** Split at the horizon, including the two separate pieces of an Arctic midnight crossing.
 * Step in real time so a clock transition cannot send the sun backwards. */
export function pathsFor(site: Site, clock: Clock) {
  const day = solarDay(site, clock)
  const first = day.at(0),
    last = day.at(1439)
  const segments: SunSample[][] = []
  const current: SunSample[] = []
  let previous: SunSample = first
  const regular = day.offsetAt(first.moment) === day.offsetAt(last.moment)
  for (let t = +first.moment; t <= +last.moment + 10 * minuteMs; t += 10 * minuteMs) {
    const moment = new Date(Math.min(t, +last.moment))
    const minute = regular ? (+moment - +first.moment) / minuteMs : minutes(zonedClock(moment, day.zone).time)
    const sample = { ...sunPosition(moment, site.lat, site.lng), minute }
    if (sample.altitude >= 0 !== previous.altitude >= 0) {
      const f = previous.altitude / (previous.altitude - sample.altitude)
      const angle = ((sample.azimuth - previous.azimuth + 540) % 360) - 180
      current.push({
        altitude: 0,
        azimuth: (previous.azimuth + angle * f + 360) % 360,
        minute: previous.minute + (minute - previous.minute) * f,
      })
      if (sample.altitude < 0) segments.push(current.splice(0))
    }
    if (sample.altitude >= 0) current.push(sample)
    previous = sample
    if (+moment === +last.moment) break
  }
  if (current.length) segments.push(current)
  return segments.filter((s) => s.length > 1)
}
export function referenceDays(date: string, style: Style) {
  return style.months.flatMap((m, i) => {
    const day = monthDate(date, i, m.day)
    return m.show && day !== date ? [{ day, colour: m.colour }] : []
  })
}
export function bearingName(angle: number) {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(angle / 45) % 8]
}
