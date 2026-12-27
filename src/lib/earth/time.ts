import {
  easeInOut,
  interpolatePose,
  normalizeBearing,
  type TourPose,
  type TourStop,
} from '../mapRecording/tourTimeline'
import { append, child, children, numeric, value, type Xml } from './xml'

function instant(raw: string) {
  if (!/^\d{4}(?:-\d\d(?:-\d\d(?:T.*)?)?)?$/.test(raw)) return
  const start = Date.parse(raw.includes('T') && !/(Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw + 'Z' : raw)
  if (!Number.isFinite(start)) return
  const date = new Date(start)
  if (raw.length === 4) date.setUTCFullYear(date.getUTCFullYear() + 1)
  else if (raw.length === 7) date.setUTCMonth(date.getUTCMonth() + 1)
  else if (raw.length === 10) date.setUTCDate(date.getUTCDate() + 1)
  else date.setTime(start + 1)
  return { start, end: date.getTime() }
}

export function timeFor(el: Xml) {
  const stamp = child(el, 'TimeStamp'),
    span = child(el, 'TimeSpan')
  if (stamp) return instant(value(stamp, 'when'))
  if (!span) return
  const begin = value(span, 'begin'),
    end = value(span, 'end')
  const first = begin ? instant(begin)?.start : -Infinity,
    last = end ? instant(end)?.start : Infinity
  if (first !== undefined && last !== undefined && first <= last)
    return { start: first, end: last === first ? last + 1 : last }
}

export function viewFor(el: Xml) {
  const camera = child(el, 'Camera'),
    view = camera ?? child(el, 'LookAt')
  if (!view) return
  const lng = numeric(view, 'longitude'),
    lat = numeric(view, 'latitude')
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return
  return {
    lng,
    lat,
    bearing: numeric(view, 'heading'),
    pitch: Math.max(0, Math.min(85, numeric(view, 'tilt'))),
    range: Math.max(1, numeric(view, camera ? 'altitude' : 'range', 1000)),
    eye: !!camera,
    altitudeMode: value(view, 'altitudeMode'),
    roll: camera ? normalizeBearing(numeric(camera, 'roll')) : 0,
  }
}
export type View = NonNullable<ReturnType<typeof viewFor>>
// MapLibre's default vertical FOV gives a focal length of 1.5 viewport heights.
const scale = (lat: number, height: number) =>
  (40075016.686 * Math.cos((Math.min(85, Math.abs(lat)) * Math.PI) / 180) * height * 1.5) / 512
export type EarthPose = TourPose & { roll?: number }
export function toPose(view: View, height: number): EarthPose {
  const { bearing, pitch } = view
  let { lng, lat, range } = view
  if (view.eye) {
    const radians = (pitch * Math.PI) / 180
    range /= Math.cos(radians)
    const degrees = (range * Math.sin(radians)) / 111320
    lng += (degrees * Math.sin((bearing * Math.PI) / 180)) / Math.max(0.08, Math.cos((lat * Math.PI) / 180))
    lat += degrees * Math.cos((bearing * Math.PI) / 180)
  }
  lat = Math.min(85, Math.max(-85, lat))
  return {
    lng: normalizeBearing(lng),
    lat,
    bearing,
    pitch,
    roll: view.roll,
    zoom: Math.max(0, Math.min(24, Math.log2(scale(lat, height) / range))),
  }
}
// An AnimatedUpdate runs alongside the camera. Only changes to local visibility
// are applied. They never touch the archived XML or the user's saved toggles.
function updates(step: Xml) {
  const update = child(step, 'Update')
  if (!update || value(update, 'targetHref')) return []
  return children(update, 'Change').flatMap((change) =>
    children(change).flatMap((el) => {
      const id = el.getAttribute('targetId')
      const visible = value(el, 'visibility')
      return id && /^(0|1|true|false)$/i.test(visible) ? [{ id, visible: /^(1|true)$/i.test(visible) }] : []
    }),
  )
}
export function playlist(el: Xml) {
  return children(child(el, 'Playlist')).map((step) => {
    const kind = step.localName!
    const mode = value(step, 'playMode')
    const changes = updates(step)
    const update = child(step, 'Update')
    const complete =
      update &&
      children(update).every(
        (item) =>
          item.localName === 'targetHref' ||
          (item.localName === 'Change' &&
            children(item).every((target) => children(target).every((field) => field.localName === 'visibility'))),
      )
    const view = viewFor(step)
    const sound = value(step, 'href')
    const supported =
      kind === 'Wait' ||
      (kind === 'FlyTo' && !!view) ||
      (kind === 'TourControl' && (!mode || mode === 'pause')) ||
      (kind === 'AnimatedUpdate' && !!complete && !!changes.length) ||
      (kind === 'SoundCue' && !!sound)
    return {
      kind,
      view,
      sound,
      changes,
      supported,
      smooth: value(step, 'flyToMode') === 'smooth',
      ms: Math.min(60000, Math.max(0, 1000 * numeric(step, 'duration'))),
      delay: Math.min(60000, Math.max(0, 1000 * numeric(step, 'delayedStart'))),
    }
  })
}

type Flight = { start: number; end: number; from: EarthPose; to: EarthPose; smooth: boolean }
function flightPose(flights: Flight[], i: number, t: number): EarthPose {
  const { from, to, start, end, smooth } = flights[i]
  const prev = flights[i - 1],
    next = flights[i + 1]
  // Leave and arrive at rest at waits and cuts. Adjacent smooth flights
  // pass through a waypoint without easing to a stop at every view.
  const incoming = prev?.smooth && prev.end === start && prev.end > prev.start
  const outgoing = next?.smooth && next.start === end && next.end > next.start
  const u = smooth
    ? t * t * (3 - 2 * t) + (incoming ? t * (1 - t) ** 2 : 0) - (outgoing ? t * t * (1 - t) : 0)
    : easeInOut(t)
  const pose = interpolatePose(from, to, u)
  const roll = normalizeBearing((from.roll ?? 0) + normalizeBearing((to.roll ?? 0) - (from.roll ?? 0)) * u)
  if (!smooth && pose.zoom !== undefined) {
    const span = Math.hypot(
      normalizeBearing(to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180),
      to.lat - from.lat,
    )
    const fit = Math.log2(360 / Math.max(span, 1e-8))
    // Rise for long bounces. Upright spins and short hops keep their range.
    const rise = Math.max(0, ((from.zoom ?? 0) + (to.zoom ?? 0)) / 2 - fit)
    pose.zoom = Math.max(0, pose.zoom - 4 * u * (1 - u) * rise)
  }
  return { ...pose, roll }
}

export function tourFor(
  steps: ReturnType<typeof playlist>,
  current: EarthPose,
  height: number,
  resolve: (view: View) => EarthPose = (view) => toPose(view, height),
) {
  const flights: Flight[] = []
  const pauses: number[] = []
  const sounds: { at: number; href: string }[] = []
  const changes: { at: number; id: string; visible: boolean }[] = []
  const stops: TourStop[] = []
  let cursor = 0,
    finish = 0
  for (const step of steps) {
    if (!step.supported) continue
    const last = stops.at(-1)
    switch (step.kind) {
      case 'Wait':
        if (last) last.holdMs += step.ms
        cursor += step.ms
        break
      case 'FlyTo': {
        const pose = resolve(step.view!)
        flights.push({
          start: cursor,
          end: cursor + step.ms,
          from: last?.pose ?? current,
          to: pose,
          smooth: step.smooth,
        })
        if (last) last.transitionMs = step.ms
        stops.push({ pose, transitionMs: 0, holdMs: 0 })
        cursor += step.ms
        break
      }
      case 'TourControl':
        if (pauses.at(-1) !== cursor) pauses.push(cursor)
        break
      case 'SoundCue':
        sounds.push({ at: cursor + step.delay, href: step.sound })
        break
      case 'AnimatedUpdate': {
        const at = cursor + step.delay + step.ms
        for (const change of step.changes) changes.push({ ...change, at })
        finish = Math.max(at, finish)
      }
    }
  }
  changes.sort((a, b) => a.at - b.at)
  return {
    durationMs: Math.max(cursor, finish),
    pauses,
    sounds,
    changes,
    stops,
    flights,
    poseAt(ms: number): EarthPose {
      let lo = 0,
        hi = flights.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (flights[mid].end <= ms) lo = mid + 1
        else hi = mid
      }
      const f = flights[lo]
      if (!f || ms <= f.start) return flights[lo - 1]?.to ?? current
      return flightPose(flights, lo, (ms - f.start) / (f.end - f.start))
    },
    visibilityAt(ms: number) {
      const flags = new Map<string, boolean>()
      for (const c of changes) {
        if (c.at > ms) break
        flags.set(c.id, c.visible)
      }
      return flags
    },
  }
}

export function appendTour(parent: Xml, name: string, stops: readonly TourStop[], height: number) {
  const tour = append(parent, 'gx:Tour')
  append(tour, 'name', name)
  const list = append(tour, 'gx:Playlist')
  stops.forEach(({ pose, holdMs }, i) => {
    const move = append(list, 'gx:FlyTo')
    append(move, 'gx:duration', i ? stops[i - 1].transitionMs / 1000 : 0)
    append(move, 'gx:flyToMode', 'smooth')
    const view = append(move, 'LookAt')
    append(view, 'longitude', ((pose.lng + 540) % 360) - 180)
    append(view, 'latitude', pose.lat)
    append(view, 'heading', pose.bearing)
    append(view, 'tilt', pose.pitch)
    append(view, 'range', scale(pose.lat, height) / 2 ** (pose.zoom ?? 12))
    if (holdMs > 0) append(append(list, 'gx:Wait'), 'gx:duration', holdMs / 1000)
  })
}
