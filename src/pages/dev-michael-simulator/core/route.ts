import type { LocalFrame } from '@/lib/engines/liveScene'
import { lineMetres, type LngLat } from '@/lib/routeTools/geometry'
import {
  pathFromCoordinates,
  placeAlongPath as roadPlacement,
  lookAheadOnPath as roadLookAhead,
  distanceAlongPath as distanceAlongRoad,
} from '@pgmaps/geo-toolkit/eye-level'
import { chapters, FILM_DURATION, indexOf, stops, type StopId } from './trip'

export const clamp = (n: number, low = 0, high = 1) => Math.max(low, Math.min(high, n))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function clockText(seconds: number) {
  const time = Math.floor(clamp(seconds, 0, FILM_DURATION))
  return [Math.floor(time / 60), time % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export const legs = stops.map((stop, i) => {
  const points = [...(i ? [stops[i - 1].point] : []), ...stop.via, stop.point]
  const path = pathFromCoordinates(points, 'road')
  const edit = i === 1 || i >= indexOf('sphere')
  const transfer = edit || stop.id === 'chain' || stop.id === 'rejoin'
  return { points, path, transfer, edit, metres: lineMetres(points), length: path[path.length - 1].distanceAlongMeters }
})

/** A stage stays resident across several stops. The drive, map and replay all
 * reference the same place as an incoming leg and a fraction along that leg. */
const chapterTimes = [0, 252, 305, 324, 396, 650, 763, 888, 1188, 1225, 1372, 1442, 1632, 1738, 1893, 2044, 2192]
export const stages = chapters.map(([day, title, area, land], chapter) => {
  const first = stops.findIndex((s) => s.chapter === chapter)
  const after = stops.findIndex((s) => s.chapter > chapter)
  const last = (after < 0 ? stops.length : after) - 1
  // Use the riding corridor for relief and light. Keep the preparation in
  // Reno and the rental truck out of the midpoint of the first trail.
  const riding = stops
    .slice(first, last + 1)
    .flatMap((s, i) => (s.approach && !legs[first + i].transfer ? legs[first + i].points : []))
  const path = pathFromCoordinates(riding.length ? riding : [stops[last].point], 'road')
  const length = path[path.length - 1].distanceAlongMeters
  const mid = roadPlacement(path, length / 2)!
  const bearing = roadLookAhead(path, length / 2, Math.max(500, length * 0.4))?.bearing ?? 135
  const start = chapterTimes[chapter]
  const size = stops.slice(first, last + 1).reduce((v, s) => v + s.approach, 0)
  return { day, title, area, land, chapter, first, last, start, size, bearing, mid }
})

export const station = stops.map((stop, i) =>
  stops.slice(stages[stop.chapter].first, i + 1).reduce((v, s) => v + s.approach, 0),
)

export type Location = ReturnType<typeof locate>
export function locate(index: number, travel = 1) {
  const leg = legs[index]
  const stop = stops[index]
  const stage = stages[stop.chapter]
  const fraction = clamp(travel)
  const metres = leg.length * fraction
  const geo = roadPlacement(leg.path, metres)!
  const ahead = roadLookAhead(leg.path, metres, Math.min(650, leg.length * 0.13))
  const heading = ahead && ahead.span > 1 ? ahead.bearing : stage.bearing
  return {
    index,
    stop,
    stage,
    fraction,
    heading,
    lng: geo.lng,
    lat: geo.lat,
    s: station[index] - stop.approach * (1 - fraction),
  }
}

/** Resolve a click on a particular leg, including trips which revisit a point. */
export function alongLeg(index: number, [lng, lat]: LngLat) {
  const { path, length } = legs[index]
  return length ? clamp((distanceAlongRoad(path, { lng, lat }) ?? 0) / length) : 1
}

/**
 * A title card often plays at the previous night's camp. Labels follow
 * the day in the edit, while the map holds that site until departure.
 */
export function filmStage(time: number) {
  for (let i = stages.length - 1; i > 0; i--) if (stages[i].start <= time) return stages[i]
  return stages[0]
}

// The film cuts ahead to the ghost towns before reaching the motel. These
// intervals place them in their travel order for the drive and line clicks.
const southbound: Partial<Record<StopId, [number, number]>> = {
  gem: [1198, 1200],
  goldfield: [1209, 1211],
  goldpoint: [1218, 1218],
  ore: [1223, 1224],
}
const visits = stops.map((stop) => southbound[stop.id] ?? [stop.at, stop.until])
export const epilogue = { garage: 2388, flashback: 2395.6, return: 2400.3, test: 2446, outtake: 2458.6 }

const montage: Array<[number, StopId]> = [
  [1001, 'table'],
  [1007, 'goldpoint'],
  [1014, 'goldfield'],
  [1019, 'gem'],
  [1020, 'mina'],
  [1026, 'ore'],
  [1042, 'goldfield'],
  [1070, 'tonopah'],
  [1099, 'cemetery'],
  [2304, 'vegas'],
  [2310, 'sphere'],
  [2316, 'luxor'],
  [2322, 'rio'],
  [2328, 'vegas'],
  [epilogue.flashback, 'luxor'],
  [epilogue.return, 'vegas'],
]
// The fraction is an estimate, grounded in the surrounding landmarks.
// The two times hold the map still during the corresponding shot.
type Pause = [number, number, number]
const pauses: Partial<Record<StopId, Pause[]>> = {
  descent: [[0.47, 142, 148]],
  storm: [[0.4, 496, 505]],
  ludwig: [[0.26, 710, 718]],
  walker: [
    [0.51, 827, 841],
    [alongLeg(indexOf('walker'), [-119.0174, 38.6543]), 843, 843],
  ],
  beatty: [[alongLeg(indexOf('beatty'), [-116.72583, 36.9371]), 1275, 1276]],
  winch: [[alongLeg(indexOf('winch'), [-115.7644, 36.0041]), 2082, 2082]],
}
// Two seconds of the lakebed chapter look down the road towards Beatty.
const roadAhead = { index: indexOf('belt'), fraction: alongLeg(indexOf('belt'), [-116.91478, 37.10903]) }
/** Where the film stops for a shot partway along a leg. */
export const pausesOn = (index: number) =>
  [
    ...(pauses[stops[index].id] ?? []).map(([fraction]) => fraction),
    ...(roadAhead.index === index ? [roadAhead.fraction] : []),
  ].sort((a, b) => a - b)
type Cue = { time: number; index: number; fraction: number; cut: boolean; anchor: number }
const cues: Cue[] = montage.map(([time, id]) => ({ time, index: indexOf(id), fraction: 1, cut: true, anchor: time }))
const segments = stops.map((stop, index) => {
  const [at, until] = visits[index]
  const cut = legs[index].edit || stop.id === 'sand' || (!stop.approach && !legs[index].transfer)
  const jump = (at >= 1001 && at < 1104) || at >= 2304
  const points: Array<[number, number]> = []
  if (!jump) {
    // The cemetery shot is a montage cut. It has no separate departure cue.
    if (index && !cut) points.push([0, stop.id === 'clown' ? stops[index - 1].at : visits[index - 1][1]])
    for (const [fraction, arrive, leave] of pauses[stop.id] ?? []) {
      cues.push({ time: arrive, index, fraction, cut: false, anchor: arrive })
      points.push([fraction, arrive])
      if (leave > arrive) {
        cues.push({ time: leave, index, fraction, cut: false, anchor: arrive })
        points.push([fraction, leave])
      }
    }
    cues.push({ time: at, index, fraction: 1, cut, anchor: at })
    if (until !== at) cues.push({ time: until, index, fraction: 1, cut: false, anchor: at })
  }
  points.push([1, at])
  return points
})
// These two seconds look down the road before the edit returns to
// the lakebed. Do not count this distance twice in Drive.
cues.push({
  time: 1259.5,
  ...roadAhead,
  cut: true,
  anchor: 1259.5,
})
cues.sort((a, b) => a.time - b.time)

export function replayAt(time: number) {
  const t = clamp(time, 0, FILM_DURATION)
  const next = cues.findIndex((c) => c.time > t)
  const a = cues[(next === -1 ? cues.length : next) - 1]
  const b = cues[next]
  const from = b?.index === a.index ? a.fraction : 0
  if (!b || b.cut || t === a.time || (a.index === b.index && a.fraction === b.fraction)) {
    return { ...locate(a.index, a.fraction), cue: a.anchor, moving: false }
  }
  const f = mix(from, b.fraction, (t - a.time) / (b.time - a.time))
  return { ...locate(b.index, f), cue: a.time, moving: true }
}

export function filmAt(index: number, fraction = 1) {
  const points = segments[index]
  const f = clamp(fraction)
  for (let i = 1; i < points.length; i++) {
    const [b, to] = points[i]
    const [a, from] = points[i - 1]
    if (b >= f && b > a) return mix(from, to, (f - a) / (b - a))
  }
  return points[points.length - 1][1]
}

/** Match the map's north for live meshes, cameras, lights and distant stems. */
export const stageFrame = (stage: Location['stage']): LocalFrame => ({
  axes: ['east', 'up', 'south'],
  origin: [0, 0, -stage.size / 2],
  bearingDegrees: stage.bearing,
})
