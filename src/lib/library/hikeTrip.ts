import { daylight, progress, type Walk } from '../routeTools/hikeNavigation'
import type { LngLat } from '../routeTools/geometry'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import type { LibraryItem, LibraryRecords, StageStop } from './model'
import type { ItemStats } from './stats'

export const advisories = [
  ['BC Parks advisories', 'https://bcparks.ca/active-advisories/'],
  ['BC Wildfire Service', 'https://wildfiresituation.nrs.gov.bc.ca/map'],
  ['DriveBC access roads', 'https://www.drivebc.ca/'],
  ['Grouse Grind conditions', 'https://www.grousemountain.com/grousegrind.html'],
] as const
export const km = (metres: number) => (metres / 1000).toFixed(2) + ' km'
export const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
export function tripDays(length: number, stops: StageStop[]) {
  const days: { from: number; to: number; end: string; water: string[] }[] = []
  let from = 0,
    water: string[] = []
  for (const s of [...stops].sort((a, b) => a.km - b.km)) {
    const d = s.km * 1000
    if (d < 0 || d > length) continue
    if (s.kind === 'water') water.push(s.name + ' · ' + km(d - from) + ' into day')
    else if (d > from && d < length) {
      days.push({ from, to: d, end: s.name, water })
      water = []
      from = d
    }
  }
  days.push({ from, to: length, end: 'Finish', water })
  return days.map((d, i) =>
    [
      'Day ' + (i + 1) + ' · ' + km(d.to - d.from) + ' to ' + d.end,
      ...(d.water.length ? d.water : ['No water planned']),
    ].join('\n'),
  )
}
export function history(records: LibraryRecords) {
  const all = records.items.flatMap((item) =>
    (item.visits ?? []).flatMap((v) => (v.completion ? [{ ...v.completion, at: v.at, name: item.title }] : [])),
  )
  all.sort((a, b) => b.at.localeCompare(a.at))
  const metres = all.reduce((s, v) => s + v.metres, 0),
    seconds = all.reduce((s, v) => s + v.seconds, 0),
    climb = all.reduce((s, v) => s + (v.climb ?? 0), 0)
  return {
    all,
    total:
      all.length +
      ' completed · ' +
      km(metres) +
      ' · ' +
      Math.round(climb) +
      ' m known climb · ' +
      Math.round(seconds / 60) +
      ' min timed',
  }
}
export function hikeBrief(start: LngLat, stats: ItemStats, now: number) {
  const light = daylight(start, now)
  if (!light) return 'Daylight unknown. Check local times.'
  const hours = stats.heights === 'none' ? undefined : stats.hours
  const left = light.set - now
  return [
    'Sunrise ' + clock(light.rise) + ' · sunset ' + clock(light.set) + ' (device time)',
    now < light.rise || left < 0 ? 'Sun below the horizon' : formatDuration(left / 3600000) + ' to sunset',
    hours && now + hours * 3600000 > light.set ? 'Estimated walk extends past sunset.' : '',
    'Allow for breaks, shade, difficult terrain and a return trip.',
  ]
    .filter(Boolean)
    .join('\n')
}
export function navigationText(walk: Walk, stats: ItemStats, now: number, item: LibraryItem) {
  const p = progress(stats.profile, walk, stats.heights === 'none' ? undefined : stats.hours, now)
  const next = [
    ...(item.stages ?? []),
    ...(item.trail?.stops ?? []).flatMap(([, name, d]) => (d == null ? [] : [{ km: d, name }])),
  ]
    .filter((s) => s.km * 1000 > (walk.along ?? 0) + 5)
    .sort((a, b) => a.km - b.km)[0]
  const alert = walk.warning
    ? 'Off route · stop and check your position.'
    : p.stale
      ? 'Waiting for a recent, accurate GPS fix.'
      : walk.far
        ? 'Away from the line · checking again.'
        : ''
  return {
    alert,
    detail: [
      walk.along == null ? 'Route progress unknown' : p.percent + '% · ' + km(p.remaining) + ' remaining',
      'ETA ' + (p.eta ? clock(p.eta) : 'unavailable'),
      walk.fix &&
        'GPS ±' +
          Math.round(walk.fix.accuracy) +
          ' m · ' +
          Math.round(walk.distance!) +
          ' m from line · ' +
          clock(walk.fix.at),
      next && 'Next · ' + next.name + ' at ' + next.km + ' km',
    ]
      .filter(Boolean)
      .join('\n'),
  }
}
