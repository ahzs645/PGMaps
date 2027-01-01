import type { RadarVolume } from '../radar-volume/types'
import { clamp, type StormCamera, type StormSettings, type Vec3 } from './types'

const RAD = Math.PI / 180
export const DEFAULT_CAMERA: StormCamera = { yaw: -22, pitch: 24, zoom: 1, panX: 0, panY: 0 }

export function constrainCamera(camera: StormCamera): StormCamera {
  return {
    yaw: (((camera.yaw % 360) + 540) % 360) - 180,
    pitch: clamp(camera.pitch, camera.flight ? -85 : 2, 90),
    zoom: clamp(camera.zoom, 0.5, 6),
    panX: clamp(camera.panX, -3, 3),
    panY: clamp(camera.panY, -3, 3),
    ...(camera.flight && {
      flight: camera.flight.map((v) => clamp(v, 0.01, 0.99)) as Vec3,
      flightMix: clamp(camera.flightMix ?? 1, 0, 1),
    }),
  }
}

/** Keep positions continuous when a presentation transitions between the two camera modes. */
export function flightTransition(a: StormCamera, b: StormCamera, t: number): Partial<StormCamera> {
  const from = a.flight ?? b.flight
  const to = b.flight ?? a.flight
  if (!from || !to) return {}
  const weight = (camera: StormCamera) => (camera.flight ? (camera.flightMix ?? 1) : 0)
  return {
    flight: from.map((v, i) => v + t * (to[i] - v)) as Vec3,
    flightMix: weight(a) + t * (weight(b) - weight(a)),
  }
}

export function domainKm({ bounds, topKm, bottomKm }: RadarVolume, exaggeration: number): Vec3 {
  const [west, south, east, north] = bounds
  const degree = 6371.0088 * RAD
  return [
    (east > west ? east - west : east + 360 - west) * degree * Math.cos(((north + south) / 2) * RAD),
    (north - south) * degree,
    (topKm - bottomKm) * exaggeration,
  ]
}

export function geoFraction({ bounds }: RadarVolume, longitude: number, latitude: number) {
  const [west, south, east, north] = bounds
  const span = east > west ? east - west : east + 360 - west
  return [((longitude - west + 360) % 360) / span, (latitude - south) / (north - south)] as const
}

export function geoPosition({ bounds }: RadarVolume, x: number, y: number) {
  const [west, south, east, north] = bounds
  const span = east > west ? east - west : east + 360 - west
  return [((west + x * span + 540) % 360) - 180, south + y * (north - south)] as const
}

export interface Projection {
  /** East, north and up, in km (with vertical exaggeration applied to z). */
  size: Vec3
  eye: Vec3
  right: Vec3
  up: Vec3
  forward: Vec3
  focus: number
  cx: number
  cy: number
  width: number
  height: number
  flightMix: number
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Perspective fit of all eight corners. Geographic labels, probes and shader use the same basis. */
export function projection(size: Vec3, camera: StormCamera, width: number, height: number): Projection {
  const az = camera.yaw * RAD
  const el = camera.pitch * RAD
  const right: Vec3 = [Math.cos(az), -Math.sin(az), 0]
  const up: Vec3 = [Math.sin(az) * Math.sin(el), Math.cos(az) * Math.sin(el), Math.cos(el)]
  const forward: Vec3 = [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), -Math.sin(el)]
  const focus = 1.85 * Math.min(width, height)
  const center: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2]
  let distance = 0
  for (const x of [-center[0], center[0]])
    for (const y of [-center[1], center[1]])
      for (const z of [-center[2], center[2]]) {
        const delta: Vec3 = [x, y, z]
        const horizontal = Math.abs(dot(right, delta)) / (width * 0.445)
        const elevation = dot(up, delta)
        const vertical = Math.abs(elevation) / (height * (elevation > 0 ? 0.4 : 0.465))
        distance = Math.max(distance, Math.max(horizontal, vertical) * focus - dot(forward, delta))
      }

  const eye: Vec3 = [
    center[0] - distance * forward[0],
    center[1] - distance * forward[1],
    center[2] - distance * forward[2],
  ]
  const flightMix = camera.flight ? (camera.flightMix ?? 1) : 0
  if (camera.flight) {
    // A flight can look up through the cells. Keep an interpolating orbit above the floor.
    eye[2] = Math.max(eye[2], 0.01 * size[2])
    // At full flight weight the eye must be independent of the fitted orbit.
    // Subtracting the two first can shift a boundary sample as the view turns.
    for (let i = 0; i < 3; i++) eye[i] = (1 - flightMix) * eye[i] + flightMix * camera.flight[i] * size[i]
  }
  const flightFocus = Math.max(width * 0.62, height * 0.56)
  return {
    size,
    eye,
    right,
    up,
    forward,
    focus: (focus + flightMix * (flightFocus - focus)) * camera.zoom,
    cx: width * (0.5 + camera.panX),
    cy: height * (0.44 + 0.06 * flightMix + camera.panY),
    width,
    height,
    flightMix,
  }
}

/** Fractional position within the data cube, southwest bottom = origin. */
export function project(p: Projection, x: number, y: number, z: number) {
  const delta: Vec3 = [x * p.size[0] - p.eye[0], y * p.size[1] - p.eye[1], z * p.size[2] - p.eye[2]]
  const depth = dot(p.forward, delta)
  const scale = p.focus / depth
  return { x: p.cx + dot(p.right, delta) * scale, y: p.cy - dot(p.up, delta) * scale, depth }
}

export function screenRay(p: Projection, x: number, y: number) {
  const dx = (x - p.cx) / p.focus
  const dy = (p.cy - y) / p.focus
  const origin = p.eye.map((n, i) => n / p.size[i]) as Vec3
  const direction = p.forward.map((n, i) => (n + dx * p.right[i] + dy * p.up[i]) / p.size[i]) as Vec3
  return { origin, direction }
}

export function sectionPlane(volume: RadarVolume, settings: StormSettings) {
  const axis = settings.section === 'ns' ? 0 : settings.section === 'ew' ? 1 : 2
  const count = [volume.width, volume.height, volume.depth][axis]
  const index = Math.round((settings.cut / 100) * (count - 1))
  return { axis, index, fraction: (index + 0.5) / count }
}

export interface ClipBox {
  min: Vec3
  max: Vec3
}

/** Retain the far side of the vertical cut. A horizontal cut always reveals the volume below. */
export function clipping(volume: RadarVolume, settings: StormSettings, p: Projection): ClipBox {
  const min: Vec3 = [0, 0, 0]
  const max: Vec3 = [1, 1, 1]
  if (settings.section !== 'none') {
    const { axis, fraction } = sectionPlane(volume, settings)
    if (axis === 2 || p.forward[axis] < 0) max[axis] = fraction
    else min[axis] = fraction
  }
  return { min, max }
}

/** Reject points behind a flight camera and lines that cross its near plane. */
export function inFront(p: Projection, point: { depth: number }) {
  return point.depth > Math.min(p.size[0], p.size[1]) * 0.002
}
