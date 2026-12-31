import type { RadarVolume } from '../radar-volume/types'
import type { Relief } from './ground'
import { clamp, type StormCamera } from './types'

/** North-first elevations in the texture coordinates of the weather volume.
 * Heights can be negative. The first MRMS layer is above sea level and the
 * KTLX reference is the radar antenna, not the bottom of the valleys. */
export interface TerrainSurface {
  width: number
  height: number
  z: Float32Array
  low: number
  high: number
  metres: number
}

const cache = new WeakMap<Relief, { origin: number; surface: TerrainSurface }>()

export function terrainSurface(
  dem: Relief | undefined,
  volume: Pick<RadarVolume, 'bottomKm' | 'topKm'>,
  referenceMetres: number,
): TerrainSurface | undefined {
  if (!dem || !Number.isFinite(referenceMetres)) return
  const origin = referenceMetres + 1000 * volume.bottomKm
  const metres = 1000 * (volume.topKm - volume.bottomKm)
  const old = cache.get(dem)
  if (old?.origin === origin && old.surface.metres === metres) return old.surface
  const { width, height } = dem
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height !== dem.metres.length ||
    !(metres > 0) ||
    !Number.isFinite(metres) ||
    !Number.isFinite(origin)
  )
    return
  let low = Infinity
  let high = -Infinity
  const z = new Float32Array(width * height)
  for (let i = 0; i < z.length; i++) {
    const elevation = dem.metres[i]
    // A partial DEM cannot safely occlude a measured radar return.
    if (!Number.isFinite(elevation)) return
    z[i] = (elevation - origin) / metres
    if (!Number.isFinite(z[i])) return
    low = Math.min(low, z[i])
    high = Math.max(high, z[i])
  }
  const surface = { width, height, z, low, high, metres }
  cache.set(dem, { origin, surface })
  return surface
}

/** Identical cell centres, clamp-to-edge addressing and bilinear interpolation
 * to the texture sampler in the WebGL ray marcher. */
export function heightAt(terrain: TerrainSurface, x: number, y: number) {
  const { width, height, z } = terrain
  const u = clamp(x * width - 0.5, 0, width - 1)
  const v = clamp((1 - y) * height - 0.5, 0, height - 1)
  const col = Math.floor(u)
  const row = Math.floor(v)
  const left = col + row * width
  const right = col < width - 1 ? left + 1 : left
  const down = row < height - 1 ? width : 0
  const fx = u - col
  const fy = v - row
  const north = z[left] + fx * (z[right] - z[left])
  const south = z[left + down] + fx * (z[right + down] - z[left + down])
  return north + fy * (south - north)
}

// Keep a moving or restored eye clear of the model surface. This is visual
// clearance for a camera only. The DEM and radar have different resolutions.
export function clearTerrain(camera: StormCamera, terrain: TerrainSurface | undefined): StormCamera {
  if (!camera.flight || !terrain) return camera
  const [x, y, z] = camera.flight
  const minimum = Math.min(0.99, heightAt(terrain, x, y) + 120 / terrain.metres)
  return z < minimum ? { ...camera, flight: [x, y, minimum] } : camera
}

export interface TerrainLevel {
  width: number
  height: number
  /** Side length in bilinear patches of the original DEM. */
  span: number
  /** Conservative upper bound in volume coordinates, north row first. */
  maxima: Float32Array
}

type TerrainHierarchy = readonly [TerrainLevel, TerrainLevel, TerrainLevel]
const hierarchies = new WeakMap<TerrainSurface, TerrainHierarchy>()

function coarsen(level: TerrainLevel): TerrainLevel {
  const width = Math.ceil(level.width / 8)
  const height = Math.ceil(level.height / 8)
  const maxima = new Float32Array(width * height).fill(-Infinity)
  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      const i = (row >> 3) * width + (col >> 3)
      maxima[i] = Math.max(maxima[i], level.maxima[row * level.width + col])
    }
  }
  return { width, height, span: level.span * 8, maxima }
}

/** Shared CPU and GPU bounds on 1, 8 and 64-patch squares. At the finest
 * level, (x * width + 0.5, (1 - y) * height + 0.5) indexes the patches.
 * The clamped half-cells at each edge give one more patch than sample. */
export function terrainHierarchy(terrain: TerrainSurface): TerrainHierarchy {
  const cached = hierarchies.get(terrain)
  if (cached) return cached
  const { width, height, z } = terrain
  const maxima = new Float32Array((width + 1) * (height + 1))
  for (let row = 0; row <= height; row++) {
    const north = Math.max(0, row - 1) * width
    const south = Math.min(height - 1, row) * width
    for (let col = 0; col <= width; col++) {
      const west = Math.max(0, col - 1)
      const east = Math.min(width - 1, col)
      maxima[row * (width + 1) + col] = Math.max(z[north + west], z[north + east], z[south + west], z[south + east])
    }
  }
  const patches = { width: width + 1, height: height + 1, span: 1, maxima }
  const tiles = coarsen(patches)
  const levels: TerrainHierarchy = [patches, tiles, coarsen(tiles)]
  hierarchies.set(terrain, levels)
  return levels
}

// Tolerance in fractions of the volume height, far below source precision.
const EPS = 1e-12

/** The clearance above a bilinear patch along a straight ray is quadratic.
 * Solve on [0, 1] of the clipped segment. An interior minimum can be the
 * first contact even with both endpoints above ground. */
function intersectPatch(
  terrain: TerrainSurface,
  col: number,
  row: number,
  u: number,
  v: number,
  z: number,
  du: number,
  dv: number,
  dz: number,
) {
  const { width, height, z: heights } = terrain
  const north = Math.max(0, row - 1) * width
  const south = Math.min(height - 1, row) * width
  const west = Math.max(0, col - 1)
  const east = Math.min(width - 1, col)
  const nw = heights[north + west]
  const dx = heights[north + east] - nw
  const dy = heights[south + west] - nw
  const cross = heights[south + east] - heights[south + west] - dx
  const c = z - nw - dx * u - dy * v - cross * u * v
  if (c <= EPS) return 0
  const b = dz - (dx + cross * v) * du - (dy + cross * u) * dv
  const a = -cross * du * dv
  if (a + b + c > EPS) {
    const minimumInside = a > 0 && b < 0 && b > -2 * a
    if (!minimumInside || 4 * a * (c - EPS) > b * b) return Infinity
  }
  // The rationalized root also handles a linear crossing without dividing by a.
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * c))
  return Math.min(1, b < 0 ? (2 * c) / (root - b) : (-b - root) / (2 * a))
}

/** Front-to-back grid traversal. Skip whole blocks only when the lowest
 * point of this segment clears the maximum of all their corner heights.
 * The recursion is bounded by the three levels, with no per-ray allocations. */
function walk(
  terrain: TerrainSurface,
  levels: TerrainHierarchy,
  level: number,
  ox: number,
  oy: number,
  oz: number,
  rx: number,
  ry: number,
  rz: number,
  start: number,
  end: number,
): number {
  const { span, width, maxima } = levels[level]
  const u = (ox + rx * start) / span
  const v = (oy + ry * start) / span
  // On a boundary start in the cell ahead. At corners advance both axes.
  let col = rx < 0 ? Math.ceil(u) - 1 : Math.floor(u)
  let row = ry < 0 ? Math.ceil(v) - 1 : Math.floor(v)
  const sx = rx < 0 ? -1 : 1
  const sy = ry < 0 ? -1 : 1
  const dx = span / Math.abs(rx)
  const dy = span / Math.abs(ry)
  let tx = rx ? ((col + Number(sx > 0)) * span - ox) / rx : Infinity
  let ty = ry ? ((row + Number(sy > 0)) * span - oy) / ry : Infinity
  let t = start
  for (;;) {
    const next = Math.max(t, Math.min(end, tx, ty))
    if (oz + rz * (rz < 0 ? next : t) <= maxima[row * width + col] + EPS) {
      if (level) {
        const hit = walk(terrain, levels, level - 1, ox, oy, oz, rx, ry, rz, t, next)
        if (hit !== Infinity) return hit
      } else {
        const dt = next - t
        const hit = intersectPatch(
          terrain,
          col,
          row,
          ox + rx * t - col,
          oy + ry * t - row,
          oz + rz * t,
          rx * dt,
          ry * dt,
          rz * dt,
        )
        if (hit !== Infinity) return t + dt * hit
      }
    }
    if (!(next < end)) return Infinity
    if (tx <= next) {
      col += sx
      tx += dx
    }
    if (ty <= next) {
      row += sy
      ty += dy
    }
    t = next
  }
}

/** First terrain intersection for picking and software rendering. Clip
 * to the DEM's own footprint and height range, independent of weather cuts. */
export function groundHit(
  terrain: TerrainSurface,
  ox: number,
  oy: number,
  oz: number,
  rx: number,
  ry: number,
  rz: number,
): number {
  if (!Number.isFinite(ox + oy + oz + rx + ry + rz)) return Infinity
  if ((!rx && (ox < 0 || ox > 1)) || (!ry && (oy < 0 || oy > 1)) || (!rz && (oz < terrain.low || oz > terrain.high)))
    return Infinity
  const ax = rx ? -ox / rx : -Infinity
  const bx = rx ? (1 - ox) / rx : Infinity
  const ay = ry ? -oy / ry : -Infinity
  const by = ry ? (1 - oy) / ry : Infinity
  const az = rz ? (terrain.low - 0.0002 - oz) / rz : -Infinity
  const bz = rz ? (terrain.high + 0.0002 - oz) / rz : Infinity
  const start = Math.max(0, Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz))
  const end = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz))
  if (!(start <= end && end < Infinity)) return Infinity

  const levels = terrainHierarchy(terrain)
  const ux = rx * terrain.width
  const uy = -ry * terrain.height
  const span = (end - start) * Math.max(Math.abs(ux), Math.abs(uy))
  const level = span >= levels[2].span ? 2 : span >= levels[1].span ? 1 : 0
  return walk(
    terrain,
    levels,
    level,
    ox * terrain.width + 0.5,
    (1 - oy) * terrain.height + 0.5,
    oz,
    ux,
    uy,
    rz,
    start,
    end,
  )
}
