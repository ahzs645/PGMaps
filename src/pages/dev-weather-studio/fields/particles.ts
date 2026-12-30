import type { ForecastFrame } from '../forecast'
import { sampleField } from '../forecast/sample'
import { displace, windAt } from './wind'
import { inverseNorthing, mercatorNorthing, radians, softenOverCities, type FieldView, type ScreenPoint } from './view'

type WindPosition = { lng: number; lat: number; u: number; v: number }
type Particle = {
  position: WindPosition
  life: number
  trail: ScreenPoint[]
}

const steps = 9
/** Over white cloud, and everywhere on a light map. */
const DARK_TRAIL = '14,43,72'

// Render the path in three tapered passes. Explicit, short histories avoid
// stale trails over a changed map, model, forecast time or missing-data mask.
function stroke(
  ctx: CanvasRenderingContext2D,
  particles: Particle[],
  first: number,
  last: number,
  opacity: number,
  width: number,
  color: string,
) {
  ctx.beginPath()
  for (const { trail } of particles) {
    if (first + 1 >= trail.length) continue
    ctx.moveTo(trail[first].x, trail[first].y)
    for (let i = first + 1; i <= last && i < trail.length; i++) ctx.lineTo(trail[i].x, trail[i].y)
  }
  ctx.lineWidth = width
  ctx.strokeStyle = `rgba(${color},${opacity})`
  ctx.stroke()
}

function paint(ctx: CanvasRenderingContext2D, particles: Particle[], color: string) {
  if (!particles.length) return
  stroke(ctx, particles, 6, 9, 0.24, 0.8, color)
  stroke(ctx, particles, 3, 6, 0.48, 1, color)
  stroke(ctx, particles, 0, 3, 0.86, 1.25, color)
}

// Preserve geographic positions through a pan. Match the new view's
// sample budget by neighbourhood so exposed edges get particles as well.
function particleSlots(view: FieldView, particles: Particle[], previous: FieldView) {
  const { west, east, north, south } = previous.bounds
  const slots = new Map<number, Particle[]>()
  const key = ({ x, y }: ScreenPoint) => Math.floor(x / 96) + Math.floor(y / 96) * Math.ceil(view.width / 96)
  for (const particle of particles) {
    const { lng, lat } = particle.position
    if (lng < view.bounds.west || lng > view.bounds.east || lat < view.bounds.south || lat > view.bounds.north) continue
    const point = view.project(lng, lat)
    if (point.x < 0 || point.x >= view.width || point.y < 0 || point.y >= view.height) continue
    const id = key(point)
    const group = slots.get(id)
    if (group) group.push(particle)
    else slots.set(id, [particle])
  }
  return (point: ScreenPoint, { lng, lat }: WindPosition) =>
    lng < west || lng > east || lat < south || lat > north ? undefined : slots.get(key(point))?.pop()
}

export function windTrails(
  view: FieldView,
  frame: Pick<ForecastFrame, 'u' | 'v' | 'grid'> & Partial<Pick<ForecastFrame, 'fields'>>,
  density: number,
  speed: number,
) {
  let target = 0
  const particles: Particle[] = []
  const overCloud: Particle[] = []
  const overMap: Particle[] = []
  // A stable seed keeps placement consistent when switching forecast hours.
  let seed = 134422
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  const { grid } = frame
  const cellsX = (grid.width - 1) / (grid.east - grid.west)
  const cellsY = (grid.height - 1) / (grid.north - grid.south)
  // Check the destination before extending a trail into a missing-data mask.
  // Carry its vector forward to use in the next integration step.
  function sample(lng: number, lat: number): WindPosition | null {
    const { bounds } = view
    if (lng < bounds.west || lng > bounds.east || lat < bounds.south || lat > bounds.north) return null
    const vector = windAt(frame, lng, lat)
    if (!vector || vector.u ** 2 + vector.v ** 2 < 0.04) return null
    return { lng, lat, u: vector.u, v: vector.v }
  }
  function next(position: WindPosition, scale: number) {
    // Fast winds at small map scales can traverse several grid cells per
    // tick. Resample along the way to follow curves and stop at data gaps.
    // Retire exceptionally long jumps instead of blocking the next frame.
    let cursor = position
    let remaining = scale
    for (let i = 0; i < 32; i++) {
      const p = displace(cursor.lng, cursor.lat, cursor, remaining)
      const dx = p.lng - cursor.lng
      const dy = p.lat - cursor.lat
      const span = Math.max(Math.abs(dx) * cellsX, Math.abs(dy) * cellsY)
      if (span <= 1) return sample(p.lng, p.lat)
      const fraction = 0.75 / span
      const step = sample(cursor.lng + dx * fraction, cursor.lat + dy * fraction)
      if (!step) return null
      remaining *= 1 - fraction
      cursor = step
    }
    return null
  }

  return (ctx: CanvasRenderingContext2D, elapsed: number, cloudOpacity = 0, camera?: FieldView) => {
    const previous = view
    if (camera) view = camera
    const { bounds, width, height, degreesPerPixel } = view
    const top = mercatorNorthing(bounds.north)
    const bottom = mercatorNorthing(bounds.south)
    // Illustrative playback rate, constant across the viewport.
    const velocity = speed * 4.8 * degreesPerPixel * Math.cos(((bounds.north + bounds.south) / 2) * radians)
    const take = camera && particles.length ? particleSlots(view, particles, previous) : null
    if (!elapsed) {
      const area = ((bounds.east - bounds.west) * (top - bottom)) / degreesPerPixel ** 2
      target = Math.min(5200, Math.ceil((density * Math.min(width * height, area)) / 430))
      particles.length = 0
    }
    ctx.clearRect(0, 0, width, height)
    if (bounds.west >= bounds.east || bounds.south >= bounds.north) return false
    let count = 0
    for (const p of particles) {
      p.life -= elapsed
      if (p.life <= 0) continue
      const moved = next(p.position, velocity * elapsed)
      if (!moved) continue
      const point = view.project(moved.lng, moved.lat)
      if (point.x < -40 || point.x > width + 40 || point.y < -40 || point.y > height + 40) continue
      p.position = moved
      p.trail.unshift(point)
      p.trail.length = Math.min(p.trail.length, steps + 1)
      particles[count++] = p
    }
    particles.length = count

    // Limit seed attempts even when nearly all of the level is below ground.
    const attempts = target - count
    for (let i = 0; i < attempts; i++) {
      const lng = bounds.west + (bounds.east - bounds.west) * random()
      const lat = inverseNorthing(bottom + (top - bottom) * random())
      const candidate = sample(lng, lat)
      if (!candidate) continue
      const point = view.project(lng, lat)
      if (point.x < 0 || point.x >= width || point.y < 0 || point.y >= height) continue
      const keep = take?.(point, candidate)
      const position = keep?.position ?? candidate
      const head = keep ? view.project(position.lng, position.lat) : point
      // A north-up pan on the flat map translates every vertex equally.
      // A new scale, tilt or terrain surface needs a newly projected path.
      if (keep && view.flat && previous.flat && view.degreesPerPixel === previous.degreesPerPixel) {
        const dx = head.x - keep.trail[0].x
        const dy = head.y - keep.trail[0].y
        for (const node of keep.trail) {
          node.x += dx
          node.y += dy
        }
        particles.push(keep)
        continue
      }
      const trail = [head]
      if (!elapsed) {
        // Warm start from the current wind field for scrubbing, still export
        // and reduced motion, where no subsequent animation frame is needed.
        let cursor = position
        for (let k = 0; k < steps; k++) {
          const prev = next(cursor, -velocity / 30)
          if (!prev) break
          trail.push(view.project(prev.lng, prev.lat))
          cursor = prev
        }
      }
      particles.push({ position, life: 0.9 + 2.6 * random(), trail })
    }
    // Preserve the masked area fraction rather than concentrating every
    // particle into a tiny patch of data after a few seconds.
    if (!elapsed) target = particles.length
    if (!target) return false
    ctx.lineCap = ctx.lineJoin = 'round'
    // Cloud cover ranges from transparent to white. Sample it at the head
    // of each trail for contrast while keeping one stroke per colour.
    const trail = view.light ? DARK_TRAIL : '241,252,255'
    overCloud.length = overMap.length = 0
    if (cloudOpacity >= 0.48 && frame.fields) {
      for (const p of particles) {
        const cloud = sampleField(grid, frame.fields.cloud, p.position.lng, p.position.lat)
        if (cloud * cloudOpacity >= 48) overCloud.push(p)
        else overMap.push(p)
      }
      paint(ctx, overCloud, DARK_TRAIL)
      paint(ctx, overMap, trail)
    } else paint(ctx, particles, trail)
    softenOverCities(ctx, view.cities)
    return true
  }
}
