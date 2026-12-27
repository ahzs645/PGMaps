import { tourTimeline, type TourPose, type TourStop } from '../mapRecording/tourTimeline'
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
  }
}
type View = NonNullable<ReturnType<typeof viewFor>>
// MapLibre's default vertical FOV gives a focal length of 1.5 viewport heights.
const scale = (lat: number, height: number) =>
  (40075016.686 * Math.cos((Math.min(85, Math.abs(lat)) * Math.PI) / 180) * height * 1.5) / 512
export function toPose(view: View, height: number): TourPose {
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
  return { lng, lat, bearing, pitch, zoom: Math.max(0, Math.min(24, Math.log2(scale(lat, height) / range))) }
}
export function playlist(el: Xml) {
  return children(child(el, 'Playlist')).map((step) => ({
    kind: step.localName,
    ms: Math.min(60000, Math.max(0, 1000 * numeric(step, 'duration'))),
    view: viewFor(step),
  }))
}
export function tourFor(steps: ReturnType<typeof playlist>, current: TourPose, height: number) {
  const stops: TourStop[] = [{ pose: current, holdMs: 0, transitionMs: 0 }]
  for (const step of steps) {
    const last = stops.at(-1)!
    if (step.kind === 'Wait') last.holdMs += step.ms
    if (step.kind === 'FlyTo' && step.view) {
      last.transitionMs = step.ms
      stops.push({ pose: toPose(step.view, height), holdMs: 0, transitionMs: 0 })
    }
  }
  return tourTimeline({ stops })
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
