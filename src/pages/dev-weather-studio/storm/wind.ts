import { sampleField } from '../forecast/sample'
import type { RadarVolume } from '../radar-volume/types'
import { terrainGeometry, terrainFraction } from './profile'
import { clipping, domainKm, inFront, project, type Projection } from './projection'
import type { StormSettings } from './types'
import { stormWind, windHeightKm, type StormWind } from './volume'

const METRES_PER_DEGREE = (6371008.8 * Math.PI) / 180
const KNOTS = 28
const TAIL = 8
type Point = { x: number; y: number }

/** Drape near-surface arrows over available terrain. Pressure overlays retain ISA heights. */
export function windFraction(volume: RadarVolume, field: StormWind, x: number, y: number) {
  if (field.level === 'surface') {
    const z = terrainFraction(volume, x, y, 10)
    if (z != null) return z
    if (volume.atmosphere || volume.terrain) return NaN
  }
  return windHeightKm(field.level) / (volume.topKm - volume.bottomKm)
}

/** Skip animation and flag the legend when the entire wind layer is above a horizontal cut. */
export function aboveWindCut(volume: RadarVolume, field: StormWind, maximum: number) {
  const base = field.level === 'surface' ? (terrainGeometry(volume)?.low ?? 0) : 0
  return base + windHeightKm(field.level) / (volume.topKm - volume.bottomKm) > maximum
}

export const windTime = (time: number) => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

export function windLegend(field: StormWind, clipped: boolean) {
  const level = field.level === 'surface' ? '10 m' : field.level + ' hPa'
  const title = level + ' wind' + (field.gust ? ' / gust' : '') + (clipped ? ' · above cut' : ' · km/h')
  return { title, source: field.provider + ' · ' + windTime(field.time) }
}

function span({ bounds: [west, , east] }: RadarVolume) {
  return east > west ? east - west : east + 360 - west
}

/** Project an in-scene point to the model grid's world copy. Both domains
 * have hard edges. In particular a broad GFS grid must not carry a path
 * beyond a small radar crop, or fill gaps in a satellite overlay. */
export function sampleWind(volume: RadarVolume, x: number, y: number, field = stormWind(volume), withGust = true) {
  if (!field || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null
  const { grid } = field
  const [west, south, , north] = volume.bounds
  const raw = west + x * span(volume)
  const lng = raw + 360 * Math.round(((grid.west + grid.east) / 2 - raw) / 360)
  const lat = south + y * (north - south)
  const u = sampleField(grid, field.u, lng, lat)
  const v = sampleField(grid, field.v, lng, lat)
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null
  const gust = withGust && field.gust ? sampleField(grid, field.gust, lng, lat) : NaN
  return { u, v, gust: Number.isFinite(gust) && gust >= 0 ? gust : null }
}

export function windSpeedLabel(sample: NonNullable<ReturnType<typeof sampleWind>>) {
  const speed = Math.round(Math.hypot(sample.u, sample.v) * 3.6)
  return sample.gust == null ? String(speed) : speed + ' / ' + Math.round(sample.gust)
}

/** Fraction of the displayed lon/lat grid traversed per second. */
export function windVector(volume: RadarVolume, y: number, u: number, v: number) {
  const [, south, , north] = volume.bounds
  const lat = south + y * (north - south)
  if (!Number.isFinite(u) || !Number.isFinite(v) || Math.abs(lat) >= 90) return null
  return {
    x: u / (METRES_PER_DEGREE * span(volume) * Math.cos((lat * Math.PI) / 180)),
    y: v / (METRES_PER_DEGREE * (north - south)),
  }
}

/**
 * Integrate an instantaneous streamline with equal time samples. Midpoint
 * integration is subdivided to less than half a grid cell at fast winds.
 * Stop at the first gap, including below-ground pressure-level samples.
 */
export function traceWind(volume: RadarVolume, seed: Point, seconds: number) {
  const field = stormWind(volume)
  if (!field) return []
  const { grid } = field
  const [, south, , north] = volume.bounds
  const columns = (span(volume) * (grid.width - 1)) / (grid.east - grid.west)
  const rows = ((north - south) * (grid.height - 1)) / (grid.north - grid.south)
  function flow(x: number, y: number) {
    const sample = sampleWind(volume, x, y, field, false)
    return sample && windVector(volume, y, sample.u, sample.v)
  }
  const points: Point[] = []
  let { x, y } = seed
  let vector = flow(x, y)
  for (let i = 0; i < KNOTS; i++) {
    if (!vector || (!vector.x && !vector.y)) break
    points.push({ x, y })
    let left = seconds
    for (let step = 0; left > 0; step++) {
      if (step >= 32) return points
      const limit = 0.45 / Math.max(Math.abs(vector.x) * columns, Math.abs(vector.y) * rows)
      const dt = Math.min(left, limit)
      const mid = flow(x + vector.x * dt * 0.5, y + vector.y * dt * 0.5)
      if (!mid) return points
      x += mid.x * dt
      y += mid.y * dt
      vector = flow(x, y)
      if (!vector) return points
      left -= dt
    }
  }
  return points
}

const cache = new WeakMap<RadarVolume, Point[][]>()

function paths(volume: RadarVolume) {
  const existing = cache.get(volume)
  if (existing) return existing
  const [width, height] = domainKm(volume, 1)
  // One knot covers 0.3% of the shorter side at a reference speed of 12 m/s.
  const seconds = (Math.min(width, height) * 3) / 12
  const streams: Point[][] = []
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 18; col++) {
      const x = (col + (row % 2 ? 0.25 : 0.75)) / 18
      const y = (row + 0.5) / 12
      const points = traceWind(volume, { x, y }, seconds)
      if (points.length > 2) streams.push(points)
    }
  }
  cache.set(volume, streams)
  return streams
}

/** Traces are drawn over the cached scene so they require no extra ray marches. */
export function drawWind(
  ctx: CanvasRenderingContext2D,
  p: Projection,
  volume: RadarVolume,
  settings: StormSettings,
  time: number,
  light = false,
) {
  const field = stormWind(volume)
  if (!field) return false
  const { min, max } = clipping(volume, settings, p)
  if (aboveWindCut(volume, field, max[2])) return false
  const streams = paths(volume)
  const lines = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
  for (let i = 0; i < streams.length; i += p.width > 580 ? 1 : 2) {
    const points = streams[i]
    const head = (time * 0.014 + i * 13.71) % (points.length + TAIL)
    let last: Point | null = null
    for (let j = 0; j <= TAIL; j++) {
      const pos = head + j - TAIL
      if (pos < 0 || pos >= points.length - 1) continue
      const k = Math.floor(pos)
      const a = points[k]
      const b = points[k + 1]
      const x = a.x + (b.x - a.x) * (pos - k)
      const y = a.y + (b.y - a.y) * (pos - k)
      const z = windFraction(volume, field, x, y)
      const at = project(p, x, y, z)
      if (x < min[0] || x > max[0] || y < min[1] || y > max[1] || !(z <= max[2]) || !inFront(p, at)) {
        last = null
        continue
      }
      if (last) {
        const line = lines[Math.floor((j - 1) / 2)]
        line.moveTo(last.x, last.y)
        line.lineTo(at.x, at.y)
      }
      last = at
    }
  }
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = light ? '#ffffffb3' : '#08354a99'
  ctx.lineWidth = 2.75
  for (let i = 0; i < lines.length; i++) {
    ctx.globalAlpha = (i + 1) / 5
    ctx.stroke(lines[i])
  }
  ctx.strokeStyle = light ? '#0a4f68' : '#c2faff'
  ctx.lineWidth = 1.3
  for (let i = 0; i < lines.length; i++) {
    ctx.globalAlpha = (i + 1) / 5
    ctx.stroke(lines[i])
  }
  ctx.restore()
  return streams.length > 0
}
