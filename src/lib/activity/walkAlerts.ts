/**
 * Alerts for a walk being recorded: a fork ahead on the planned way, halfway round, and each kilometre or
 * mile (`docs/activity-recording.md`, **Walk alerts**). One small state is carried from fix to fix, so the
 * background task can keep it in the journal and carry on after the phone restarts the app.
 *
 * The turn-back alert depends on time alone, so the phone also schedules it (`turnBackDelay`) for someone
 * standing still, when no fix comes.
 *
 * Pure: no DOM, React Native or network access.
 */
import { cumulativeMetres, lineMetres, segmentMetres, type LngLat } from '../routeTools/geometry'
import type { RouteFork } from '../routeTools/forks'
import { ACTIVITY_LIMITS, type RecordingActivity } from './activities'
import { formatClock, formatTrackDistance } from './format'
import { METRES_PER_MILE, type DistanceUnits } from './trackStats'

export const FORK_DISTANCES = [50, 20] as const
export const TURN_BACK_MINUTES = [15, 30, 45, 60, 90, 120, 180] as const
export type ForkDistance = (typeof FORK_DISTANCES)[number]
export type TurnBackMinutes = (typeof TURN_BACK_MINUTES)[number]

/** Only what differs from the defaults is stored: forks at 50 m and halfway on; the others off. */
export interface WalkAlertSettings {
  fork?: false | ForkDistance
  halfway?: false
  turnBack?: TurnBackMinutes
  split?: true
}

/** The stored choices, checked; undefined when they are all the defaults. */
export function readWalkAlerts(raw: unknown): WalkAlertSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const turnBack = TURN_BACK_MINUTES.find((v) => v === r.turnBack)
  const out: WalkAlertSettings = {
    ...(r.fork === false || r.fork === 20 ? { fork: r.fork } : {}),
    ...(r.halfway === false ? { halfway: false as const } : {}),
    ...(turnBack ? { turnBack } : {}),
    ...(r.split === true ? { split: true as const } : {}),
  }
  return Object.keys(out).length ? out : undefined
}

export const forkDistance = (settings: WalkAlertSettings | undefined): false | ForkDistance => settings?.fork ?? 50

/** A planned way to follow. A loop can be walked either way round, so it carries its forks both ways. */
export interface WalkRoute {
  kind: 'loop' | 'route'
  name: string
  path: LngLat[]
  forks: RouteFork[]
  back?: RouteFork[]
}

export interface WalkAlert {
  kind: 'fork' | 'halfway' | 'split' | 'turn-back' | 'off-route'
  title: string
  body: string
}

export interface WalkProgress {
  /** The last place distance was counted from. */
  at?: LngLat
  /** When the last believable fix came. */
  seen?: number
  metres: number
  /** Whole kilometres or miles announced, and the recording time at the last one. */
  splits: number
  splitMs: number
  /** Metres along the planned way, and metres walked since it was last matched. */
  along: number
  loose: number
  reversed?: boolean
  /** The next fork to announce, as an index into the forks in the direction walked. */
  fork: number
  halfway?: boolean
  turnedBack?: boolean
}

export const startWalk = (): WalkProgress => ({ metres: 0, splits: 0, splitMs: 0, along: 0, loose: 0, fork: 0 })

/** Closer than this to the last counted place is GPS wander, not walking. */
const STEP_METRES = 12
/** A fix within this of the planned way is on it. */
const ON_ROUTE_METRES = 30
/** How far past the last match to look for the walker, before what they have walked since. */
const LOOK_AHEAD_METRES = 60

export interface WalkFix {
  point: LngLat
  t: number
  /** Recording time so far, pauses left out. */
  activeMs: number
  /** When the recording last started or resumed. What was travelled during a pause is not counted. */
  since?: number
}

export function stepWalk(
  before: WalkProgress,
  fix: WalkFix,
  walk: { route?: WalkRoute; settings?: WalkAlertSettings; units?: DistanceUnits; activity?: RecordingActivity },
): { progress: WalkProgress; alerts: WalkAlert[] } {
  const progress = { ...before }
  const alerts: WalkAlert[] = []
  const { route, settings } = walk
  const units = walk.units ?? 'metric'
  if (progress.at && fix.since != null && (progress.seen ?? 0) < fix.since) {
    // Look for the walker again as far along the planned way as they moved while paused.
    progress.loose += segmentMetres(progress.at, fix.point)
    progress.at = progress.seen = undefined
  }
  progress.at ??= fix.point
  const moved = segmentMetres(progress.at, fix.point)
  const seconds = (fix.t - (progress.seen ?? fix.t)) / 1000
  const reachable = STEP_METRES + seconds * ACTIVITY_LIMITS[walk.activity ?? 'hike'].maxPlausibleSpeed
  // A jump is dropped, but after a minute of fixes from there the phone really is there.
  if (moved > reachable && seconds < 60) return { progress, alerts }
  progress.seen = fix.t
  if (moved >= STEP_METRES) {
    progress.metres += moved
    progress.loose += moved
    progress.at = fix.point
  }

  const unit = units === 'imperial' ? METRES_PER_MILE : 1000
  const whole = Math.floor(progress.metres / unit)
  if (whole > progress.splits) {
    if (settings?.split) {
      const last = fix.activeMs - progress.splitMs
      const name = units === 'imperial' ? 'mile' : 'km'
      alerts.push({
        kind: 'split',
        title: whole + ' ' + (units === 'imperial' && whole > 1 ? 'miles' : name),
        body:
          (whole > 1 && whole - progress.splits === 1 ? 'Last ' + name + ' in ' + formatClock(last) + ', ' : '') +
          formatClock(fix.activeMs) +
          ' in all.',
      })
    }
    progress.splits = whole
    progress.splitMs = fix.activeMs
  }
  const turnBack = settings?.turnBack
  if (turnBack && !route && !progress.turnedBack && fix.activeMs >= turnBack * 60_000) {
    progress.turnedBack = true
    alerts.push(turnBackAlert(turnBack))
  }
  if (route && route.path.length > 1) follow(progress, fix.point, route, settings, units, alerts)
  return { progress, alerts }
}

function follow(
  progress: WalkProgress,
  point: LngLat,
  route: WalkRoute,
  settings: WalkAlertSettings | undefined,
  units: DistanceUnits,
  alerts: WalkAlert[],
) {
  const total = lineMetres(route.path)
  const ahead = (path: LngLat[]) =>
    nearestAlong(
      path,
      point,
      progress.along - ON_ROUTE_METRES,
      progress.along + LOOK_AHEAD_METRES + 1.5 * progress.loose,
    )
  let path = progress.reversed ? [...route.path].reverse() : route.path
  let hit = ahead(path)
  // Off the way as planned, but on the same loop walked the other way round.
  if (
    !hit &&
    route.back &&
    !progress.reversed &&
    progress.along + LOOK_AHEAD_METRES + 1.5 * progress.loose < total / 2
  ) {
    const other = [...route.path].reverse()
    hit = ahead(other)
    if (hit) {
      path = other
      progress.reversed = true
      progress.fork = 0
    }
  }
  if (!hit) return
  progress.along = Math.max(progress.along - ON_ROUTE_METRES, hit)
  progress.loose = 0
  const forks = (progress.reversed ? route.back : route.forks) ?? []
  const within = forkDistance(settings)
  while (progress.fork < forks.length && forks[progress.fork].along <= progress.along) progress.fork++
  const fork = forks[progress.fork]
  // One at a time: a fork just after another waits until the first is behind.
  const clear = !progress.fork || forks[progress.fork - 1].along <= progress.along
  if (fork && clear && within && fork.along - progress.along <= within) {
    const metres = Math.max(5, Math.round((fork.along - progress.along) / 5) * 5)
    const way = fork.turn === 'straight' ? 'Keep straight' : 'Go ' + fork.turn
    alerts.push({
      kind: 'fork',
      title: 'Fork in ' + formatTrackDistance(metres, units),
      body: way + (fork.name ? ' on ' + fork.name : '') + '.',
    })
    progress.fork++
  }
  if (!progress.halfway && progress.along >= total / 2) {
    progress.halfway = true
    if (settings?.halfway !== false)
      alerts.push({
        kind: 'halfway',
        title: 'Halfway',
        body:
          formatTrackDistance(total - progress.along, units) +
          (route.kind === 'loop' ? ' back to where you started.' : ' to go.'),
      })
  }
}

/** The first place on the line, between two distances along it, that is nearest the point and close enough. */
function nearestAlong(path: LngLat[], point: LngLat, from: number, to: number): number | undefined {
  const at = cumulativeMetres(path)
  const dy = 111195
  const dx = dy * Math.cos((point[1] * Math.PI) / 180)
  let best = ON_ROUTE_METRES
  let along: number | undefined
  for (let i = 1; i < path.length; i++) {
    if (at[i] < from) continue
    if (at[i - 1] > to) break
    const x = (point[0] - path[i - 1][0]) * dx
    const y = (point[1] - path[i - 1][1]) * dy
    const vx = (path[i][0] - path[i - 1][0]) * dx
    const vy = (path[i][1] - path[i - 1][1]) * dy
    const length2 = vx * vx + vy * vy
    const span = at[i] - at[i - 1]
    let t = length2 ? Math.max(0, Math.min(1, (x * vx + y * vy) / length2)) : 0
    if (span > 0) t = Math.max((from - at[i - 1]) / span, Math.min((to - at[i - 1]) / span, t))
    const miss = Math.hypot(x - t * vx, y - t * vy)
    if (miss < best) {
      best = miss
      along = at[i - 1] + t * span
    }
  }
  return along
}

/**
 * Milliseconds until the turn-back alert, or null when there is none to give: it is off, its time has
 * passed, or a planned way already says when to come back.
 */
export function turnBackDelay(
  settings: WalkAlertSettings | undefined,
  activeMs: number,
  route?: Pick<WalkRoute, 'kind'>,
): number | null {
  if (!settings?.turnBack || route) return null
  const left = settings.turnBack * 60_000 - activeMs
  return left > 0 ? left : null
}

export function turnBackAlert(minutes: number): WalkAlert {
  return {
    kind: 'turn-back',
    title: 'Time to turn back',
    body: minutes + ' minutes out. Head back now to take about as long again.',
  }
}

/** Whether a recording has anything to announce, and so needs leave to notify. */
export function wantsAlerts(settings: WalkAlertSettings | undefined, route?: WalkRoute): boolean {
  return !!(
    settings?.split ||
    (route ? settings?.halfway !== false || (forkDistance(settings) && route.forks.length) : settings?.turnBack)
  )
}

/** One line for the settings: what a planned walk and a plain recording will buzz for. */
export function walkAlertSummary(settings: WalkAlertSettings | undefined, units: DistanceUnits = 'metric'): string {
  const fork = forkDistance(settings)
  const split = settings?.split && (units === 'imperial' ? 'each mile' : 'each kilometre')
  const planned = [fork && 'forks ' + fork + ' m ahead', settings?.halfway !== false && 'halfway', split]
  const free = [settings?.turnBack && 'turning back after ' + settings.turnBack + ' min', split]
  const list = (parts: unknown[]) => parts.filter(Boolean).join(', ') || 'nothing'
  return 'A planned walk: ' + list(planned) + '. Any other recording: ' + list(free) + '.'
}
