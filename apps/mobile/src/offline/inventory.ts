import type { Place } from '@/lib/mapApps/places'
import type { Area } from './area'
import { serviceTime } from '../tools/schedule'

export type DataDate = { kind: 'schedule' | 'station' | 'reports' | 'drought'; date: string }
export function validDataDate(value: DataDate) {
  return (
    !!value &&
    ['schedule', 'station', 'reports', 'drought'].includes(value.kind) &&
    typeof value.date === 'string' &&
    (value.kind === 'station' ? /^\d{4}-\d\d-\d\dT\d\d:00:00Z$/ : /^\d{4}-\d\d-\d\d$/).test(value.date) &&
    Number.isFinite(Date.parse(value.date))
  )
}

/** Only expose source dates we actually know. Never use the save date as the observation time. */
export function dataDate(places: Place[]): DataDate | undefined {
  let last: DataDate | undefined
  function include(kind: DataDate['kind'], date: string) {
    if ((!last || last.date < date) && validDataDate({ kind, date })) last = { kind, date }
  }
  for (const { facts } of places) {
    if (facts?.schedule) include('schedule', facts.schedule.date)
    if (facts?.trend) include('reports', facts.trend.to)
    for (const [hour] of facts?.hours ?? []) include('station', hour + ':00:00Z')
    for (const [day, v] of facts?.drought ?? []) if (v != null) include('drought', day)
  }
  return last
}

export function freshness(a: Area, now: Date) {
  const days = Math.floor((now.getTime() - Date.parse(a.savedAt)) / 86400000)
  const saved =
    days < 0
      ? 'Check device date'
      : days === 0
        ? 'Saved in the last 24 h'
        : days === 1
          ? 'Saved 1 day ago'
          : 'Saved ' + days + ' days ago'
  const data = a.dataDate
  if (data?.kind === 'schedule') {
    const current = serviceTime(now).day
    return {
      label:
        data.date < current ? 'Past service day' : data.date === current ? 'Today’s timetable' : 'Upcoming timetable',
      review: data.date < current,
      source: 'Schedule · ' + data.date + ' Pacific',
    }
  }
  if (data?.kind === 'station') {
    const hours = Math.floor((now.getTime() - Date.parse(data.date)) / 3600000)
    return {
      label:
        hours < 0
          ? 'Check reading date'
          : hours < 1
            ? 'Reading in the last hour'
            : 'Latest reading · ' + hours + ' h ago',
      review: hours >= 24 || hours < 0,
      source: 'Latest observation · ' + data.date.slice(0, 13).replace('T', ' ') + ':00 UTC',
    }
  }
  const source = data
    ? (data.kind === 'reports' ? 'Reports through ' : 'Latest basin report · ') + data.date
    : undefined
  return { label: saved, review: days >= 30 || days < 0, source }
}

export type InventoryOrder = 'new' | 'size' | 'old' | 'review' | 'updates'
export function inventory(
  areas: Area[],
  now: Date,
  order: InventoryOrder,
  checks?: ReadonlyMap<string, { changed: boolean }>,
) {
  const all = areas.map((area) => ({ area, ...freshness(area, now) }))
  const rows =
    order === 'updates'
      ? all.filter((row) => checks?.get(row.area.id)?.changed)
      : order === 'review'
        ? all.filter((row) => row.review)
        : all.slice()
  rows.sort(({ area: a }, { area: b }) =>
    order === 'size' ? b.bytes - a.bytes : (order === 'new' ? -1 : 1) * (Date.parse(a.savedAt) - Date.parse(b.savedAt)),
  )
  return { rows, review: all.filter((r) => r.review).length, bytes: areas.reduce((s, a) => s + a.bytes, 0) }
}
