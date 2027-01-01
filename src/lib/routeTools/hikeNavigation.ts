import { localFrame, segmentMetres, type LngLat } from './geometry'
import { simplifyToBudget } from './edit'

export type TrailFix = { at: number; point: LngLat; accuracy: number; altitude?: number }
export type Walk = {
  fix?: TrailFix
  along?: number
  distance?: number
  first?: number
  since?: number
  far: number
  warning: boolean
  track: TrailFix[]
  walked: number
  weak?: boolean
}
export const startWalk = (): Walk => ({ far: 0, warning: false, track: [], walked: 0 })
type Line = { points: LngLat[]; distances: number[] }

/** Prefer the next plausible segment at crossings and on overlapping returns.
 * Never snap a recorded fix to the plan. */
function match(line: Line, fix: TrailFix, prev: Walk) {
  const frame = localFrame(fix.point)
  const { points, distances } = line
  const travel = prev.fix ? segmentMetres(prev.fix.point, fix.point) : 0
  const target = (prev.along ?? 0) + travel
  let best = Infinity,
    distance = Infinity,
    along = 0
  let [x, y] = frame.toXY(points[0])
  for (let i = 1; i < points.length; i++) {
    const [u, v] = frame.toXY(points[i])
    const dx = u - x,
      dy = v - y
    const t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const gap = Math.hypot(x + t * dx, y + t * dy)
    const m = distances[i - 1] + t * (distances[i] - distances[i - 1])
    const score = gap + (prev.along === undefined ? 0 : Math.min(60, Math.abs(m - target) * 0.12))
    if (score < best) {
      best = score
      distance = gap
      along = m
    }
    x = u
    y = v
  }
  return { distance, along }
}

export function followFix(line: Line, prev: Walk, fix: TrailFix, record: boolean, now: number): Walk {
  if (prev.fix && prev.fix.at >= fix.at) return prev
  const [lon, lat] = fix.point
  if (
    ![fix.at, lon, lat, fix.accuracy].every(Number.isFinite) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    fix.accuracy > 40 ||
    fix.accuracy < 0 ||
    Math.abs(now - fix.at) > 30000
  )
    return { ...prev, weak: true }
  const { distance, along } = match(line, fix, prev)
  const far = distance > Math.max(55, fix.accuracy * 2) ? prev.far + 1 : 0
  const warning = far >= 2 || (prev.warning && distance > 35)
  const on = distance <= Math.max(35, fix.accuracy) && !warning
  let { track, walked } = prev
  const last = track[track.length - 1]
  if (record) {
    const delta = last ? segmentMetres(last.point, fix.point) : 0
    if (!last || (delta >= Math.max(4, fix.accuracy * 0.6) && delta <= 30 + (fix.at - last.at) * 0.007)) {
      track = [...track, fix]
      walked += delta
      if (track.length > 5000) {
        const keep = new Set(
          simplifyToBudget(
            track.map((p) => p.point),
            4000,
          ),
        )
        track = track.filter((p) => keep.has(p.point))
      }
    }
  }
  return {
    fix,
    along: on ? along : prev.along,
    distance,
    far,
    warning,
    track,
    walked,
    first: prev.first ?? (on ? along : undefined),
    since: prev.since ?? (on ? fix.at : undefined),
  }
}

export function progress(line: Line, walk: Walk, hours: number | undefined, now: number) {
  const length = line.distances[line.distances.length - 1],
    along = walk.along ?? 0
  const remaining = Math.max(0, length - along)
  const elapsed = now - (walk.since ?? now),
    advanced = along - (walk.first ?? along)
  const stale = walk.weak || !walk.fix || now - walk.fix.at > 45000
  const pace = advanced >= 200 && elapsed > 120000 ? elapsed / advanced : undefined
  const estimated = hours ? (hours * 3600000) / length : undefined
  const rate = pace && estimated ? Math.max(pace, estimated) : (pace ?? estimated)
  const eta = rate && !stale && !walk.warning && !walk.far && walk.along != null ? now + rate * remaining : undefined
  return { remaining, percent: Math.floor((along * 100) / (length || 1)), eta, stale }
}

/** NOAA fractional-year approximation at the trailhead. Times are instants.
 * Terrain, cloud and tree cover can shorten usable light. */
export function daylight([lon, lat]: LngLat, now: number) {
  const day = 86400000,
    rad = Math.PI / 180
  const midnight = Math.floor(now / day + lon / 360) * day
  const n = (midnight - Date.UTC(new Date(midnight).getUTCFullYear(), 0, 1)) / day
  const g = (2 * Math.PI * n) / 365,
    c = Math.cos,
    s = Math.sin
  const eq = 229.18 * (0.000075 + 0.001868 * c(g) - 0.032077 * s(g) - 0.014615 * c(2 * g) - 0.040849 * s(2 * g))
  const dec =
    0.006918 -
    0.399912 * c(g) +
    0.070257 * s(g) -
    0.006758 * c(2 * g) +
    0.000907 * s(2 * g) -
    0.002697 * c(3 * g) +
    0.00148 * s(3 * g)
  const angle = Math.acos((c(90.833 * rad) - s(lat * rad) * s(dec)) / (c(lat * rad) * c(dec))) / rad
  if (!Number.isFinite(angle)) return
  const noon = midnight + (720 - 4 * lon - eq) * 60000
  return { rise: noon - angle * 240000, set: noon + angle * 240000 }
}
