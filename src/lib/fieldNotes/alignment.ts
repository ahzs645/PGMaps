import type { LngLat } from '@/lib/geo/mapSketch'
import { maxRadial, radialFactor, undoRadial } from './lens'
import type { Scene } from './scene'

export type Eye = Scene['camera']['position']
export type Capture = { point?: LngLat; fov?: number; heading?: number; altitude?: number; fixAccuracyM?: number }
export function validCapture(c: Capture) {
  return (
    !!c &&
    typeof c === 'object' &&
    !Array.isArray(c) &&
    Object.keys(c).length > 0 &&
    Object.keys(c).every((k) => ['point', 'fov', 'heading', 'altitude', 'fixAccuracyM'].includes(k)) &&
    (c.point === undefined ||
      (Array.isArray(c.point) &&
        c.point.length === 2 &&
        c.point.every(Number.isFinite) &&
        Math.abs(c.point[0]) <= 180 &&
        Math.abs(c.point[1]) < 85)) &&
    (c.fov === undefined || (Number.isFinite(c.fov) && c.fov >= 1 && c.fov <= 175)) &&
    (c.heading === undefined || (Number.isFinite(c.heading) && c.heading >= 0 && c.heading <= 360)) &&
    (c.fixAccuracyM === undefined ||
      (!!c.point && Number.isFinite(c.fixAccuracyM) && c.fixAccuracyM > 0 && c.fixAccuracyM <= 30)) &&
    (c.altitude === undefined ||
      (!!c.point && Number.isFinite(c.altitude) && c.altitude >= -500 && c.altitude <= 10000))
  )
}
/** Only for a photo just taken here. A library image never inherits the device location. */
export function withCameraFix(
  metadata: Capture | undefined,
  fix: { lon: number; lat: number; at: number; accuracyM: number | null } | undefined | null,
  now: number,
): Capture | undefined {
  if (
    metadata?.point ||
    !fix ||
    fix.accuracyM === null ||
    !(now >= fix.at && now - fix.at <= 20000) ||
    (fix.lon === 0 && fix.lat === 0)
  )
    return metadata
  const candidate: Capture = { ...metadata, point: [fix.lon, fix.lat], fixAccuracyM: fix.accuracyM }
  return validCapture(candidate) ? candidate : metadata
}
/** Keep the original terrain key even when the photo moves the camera. */
export function eyeAt(s: Scene, [lng, lat]: LngLat, altitude?: number): Eye | undefined {
  const x = (lng - s.origin.lng) * metres * Math.cos(s.origin.lat * rad),
    y = (lat - s.origin.lat) * metres
  const h = heightAt(s.terrain, x, y)
  if (!Number.isFinite(h)) return
  const [a, b, z] = s.camera.position
  const original = z - heightAt(s.terrain, a, b)
  const eye = altitude ?? h + (original > 0 && original < 5000 ? original : 1.7)
  if (eye > h && eye - h <= 10000) return [x, y, eye]
}
export function atEye(s: Scene, eye?: Eye): Scene {
  if (!eye || !(heightAt(s.terrain, eye[0], eye[1]) < eye[2])) return s
  return { ...s, camera: { ...s.camera, position: eye } }
}
export type Alignment = {
  radial?: number
  eye?: Eye
  grid: string
  bearing: number
  pitch: number
  roll: number
  fov: number
  opacity: number
  openings: boolean
  field: boolean
}
export function validAlignment(a: Alignment) {
  return (
    !!a &&
    typeof a.grid === 'string' &&
    /^[0-9a-f]{8}$/.test(a.grid) &&
    Object.keys(a).every((k) =>
      ['grid', 'bearing', 'pitch', 'roll', 'fov', 'opacity', 'openings', 'field', 'eye', 'radial'].includes(k),
    ) &&
    (a.radial === undefined || (Number.isFinite(a.radial) && Math.abs(a.radial) <= maxRadial)) &&
    (a.eye === undefined ||
      (Array.isArray(a.eye) && a.eye.length === 3 && a.eye.every((n) => Number.isFinite(n) && Math.abs(n) < 1e8))) &&
    [a.bearing, a.pitch, a.roll, a.fov, a.opacity].every(Number.isFinite) &&
    Math.abs(a.bearing) <= 360 &&
    Math.abs(a.pitch) <= 90 &&
    Math.abs(a.roll) <= 180 &&
    a.fov > 0 &&
    a.fov < 180 &&
    a.opacity >= 0 &&
    a.opacity <= 100 &&
    typeof a.openings === 'boolean' &&
    typeof a.field === 'boolean'
  )
}
const keys = new WeakMap<Scene, string>()
/** Detect a different viewpoint or grid on reopen. Never apply a pose to another terrain by default. */
export function gridKey(scene: Scene) {
  const known = keys.get(scene)
  if (known) return known
  const { terrain: t, origin: o, camera: c } = scene
  let hash = 2166136261
  const bytes = new DataView(new ArrayBuffer(8))
  const mix = (n: number) => {
    bytes.setFloat64(0, n, true)
    hash = Math.imul(hash ^ bytes.getInt32(0, true), 16777619)
    hash = Math.imul(hash ^ bytes.getInt32(4, true), 16777619)
  }
  for (const n of [o.lng, o.lat, ...c.position, t.west, t.south, t.spacing, t.columns, t.rows]) mix(n)
  for (const z of t.heights) mix(z ?? NaN)
  const id = (hash >>> 0).toString(16).padStart(8, '0')
  keys.set(scene, id)
  return id
}
export function initialAlignment(s: Scene, photo: boolean, saved?: Alignment): Alignment {
  const c = s.camera,
    grid = gridKey(s)
  return saved?.grid === grid && validAlignment(saved) && (!saved.eye || atEye(s, saved.eye) !== s)
    ? saved
    : {
        grid,
        bearing: c.bearingDegrees % 360,
        pitch: c.pitchDegrees,
        roll: 0,
        fov: c.verticalFovDegrees,
        opacity: photo ? 25 : 100,
        openings: true,
        field: true,
      }
}
export const rad = Math.PI / 180
const metres = 6371008.8 * rad
export function toGround(s: Scene, x: number, y: number): LngLat {
  return [s.origin.lng + x / (metres * Math.cos(s.origin.lat * rad)), s.origin.lat + y / metres]
}
export function heightAt(t: Scene['terrain'], x: number, y: number) {
  const a = (x - t.west) / t.spacing,
    b = (y - t.south) / t.spacing
  if (a < 0 || b < 0 || a > t.columns - 1 || b > t.rows - 1) return NaN
  const i = Math.min(Math.floor(a), t.columns - 2),
    j = Math.min(Math.floor(b), t.rows - 2)
  const k = j * t.columns + i
  const h = t.heights,
    e = h[k],
    f = h[k + 1],
    g = h[k + t.columns],
    l = h[k + t.columns + 1]
  if (e == null || f == null || g == null || l == null) return NaN
  return (e * (1 - a + i) + f * (a - i)) * (1 - b + j) + (g * (1 - a + i) + l * (a - i)) * (b - j)
}
function axes(a: Alignment) {
  const b = a.bearing * rad,
    p = a.pitch * rad,
    r = a.roll * rad
  return {
    sb: Math.sin(b),
    cb: Math.cos(b),
    sp: Math.sin(p),
    cp: Math.cos(p),
    sr: Math.sin(r),
    cr: Math.cos(r),
    tan: Math.tan((a.fov * rad) / 2),
  }
}
// Local east/north metres. Stop at a gap, never skip a ridge while looking for the far side.
function firstHit(s: Scene, dx: number, dy: number, dz: number, limit = Infinity): LngLat | undefined {
  const [x, y, z] = s.camera.position,
    t = s.terrain
  const step = (t.spacing * 0.2) / Math.max(0.001, Math.hypot(dx, dy))
  const above = (d: number) => z + dz * d - heightAt(t, x + dx * d, y + dy * d)
  let low = 0
  if (!(above(0) > 0)) return
  for (let i = 1; i <= 16000; i++) {
    let high = Math.min(limit, step * i)
    const v = above(high)
    if (!Number.isFinite(v)) return
    if (v <= 1e-7) {
      for (let j = 0; j < 14; j++) {
        const mid = (low + high) / 2
        if (above(mid) > 0) low = mid
        else high = mid
      }
      return [x + high * dx, y + high * dy]
    }
    if (high >= limit) return
    low = high
  }
}
export function groundFromPixel(s: Scene, a: Alignment, ratio: number, [u, v]: LngLat) {
  const { sb, cb, sp, cp, sr, cr, tan } = axes(a)
  const nx = (2 * u - 1) * ratio,
    ny = 1 - 2 * v
  const scale = tan * undoRadial((nx * nx + ny * ny) / (1 + ratio * ratio), a.radial)
  const right = nx * scale,
    up = ny * scale
  const east = right * cr - up * sr,
    vertical = right * sr + up * cr
  const forward = cp - vertical * sp
  return firstHit(s, forward * sb + east * cb, forward * cb - east * sb, sp + vertical * cp)
}
export function pixelFromGround(s: Scene, a: Alignment, ratio: number, [x, y]: LngLat): LngLat | undefined {
  const [cx, cy, cz] = s.camera.position
  const z = heightAt(s.terrain, x, y)
  if (!Number.isFinite(z)) return
  const { sb, cb, sp, cp, sr, cr, tan } = axes(a)
  const dx = x - cx,
    dy = y - cy,
    dz = z - cz
  const f = sb * dx + cb * dy,
    depth = f * cp + dz * sp
  if (depth < 0.5) return
  const right = cb * dx - sb * dy,
    up = dz * cp - f * sp
  const nx = (right * cr + up * sr) / (tan * depth),
    ny = (up * cr - right * sr) / (tan * depth)
  const scale = radialFactor((nx * nx + ny * ny) / (1 + ratio * ratio), a.radial)
  const u = 0.5 + (nx * scale) / (2 * ratio),
    v = 0.5 - (ny * scale) / 2
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return
  const hit = firstHit(s, dx, dy, dz, 1)
  if (!hit || Math.hypot(hit[0] - x, hit[1] - y) > Math.max(0.5, s.terrain.spacing * 0.025)) return
  return [u, v]
}
