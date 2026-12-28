/**
 * One hectare of a LiDAR survey for a walk (`docs/lidar-walk.md`): its dense returns and the skyline round it, as
 * `scripts/lidar/plumas_walk.py` writes them. Its ground and crowns are the survey tile's (`change/surveys.ts`), with the
 * wider landscape's ground between the two. DOM-free and network-free.
 */
import { binaryGrid } from '@/lib/geo/observationGrid'
import { surfaceHeight } from '@/lib/geo/surfaceHeight'

/** Metres from the hectare's centre to its edge. */
export const HECTARE_HALF = 50

export type Hectare = {
  id: string
  days: readonly string[]
  /** Returns the survey has in the hectare, and those kept to draw. */
  total: number
  shown: number
  /** East, north, up from the tile's zero, height above ground: centimetres, four to a return. */
  points: Int16Array
  skyline: { half: number; step: number; side: number; decimetres: Int16Array }
}

type Packed = {
  version: number
  id: string
  days: string[]
  total: number
  points: string
  skyline: { half: number; step: number; heights: string }
}

export function decodeHectare(id: string, data: Packed): Hectare {
  if (data.version !== 1 || data.id !== id || !(data.total > 0) || !data.days?.length)
    throw Error('Unexpected LiDAR hectare')
  const shown = atob(data.points).length / 8
  const { half, step } = data.skyline
  const side = (2 * half) / step + 1
  if (!Number.isInteger(shown) || shown > data.total || !Number.isInteger(side)) throw Error('Unexpected LiDAR hectare')
  return {
    id,
    days: data.days,
    total: data.total,
    shown,
    points: binaryGrid(data.points, shown * 4, 'short'),
    skyline: { half, step, side, decimetres: binaryGrid(data.skyline.heights, side * side, 'short') },
  }
}

/** The survey's own 1 m ground: 201 posts a side in centimetres, -32768 where it has none. */
export type TileGround = Int16Array
/** The wider landscape's ground: 241 posts a side, 8 m apart, in decimetres of absolute height, and where its centre is. */
export type RegionGround = { decimetres: Int16Array; east: number; north: number }

const TILE_HALF = 100
/** The tile's ground is eased into the next over its outer metres, as the comparison map does. */
const EASE = 4

/**
 * Metres above the tile's zero at a point east and north of its centre: the survey's ground, then the landscape's, then
 * the skyline's, each eased into the next so that no step shows. NaN past them all.
 */
export function groundSampler(tile: TileGround, zero: number, skyline: Hectare['skyline'], region?: RegionGround) {
  const sky = (e: number, n: number) =>
    Math.max(Math.abs(e), Math.abs(n)) > skyline.half
      ? NaN
      : surfaceHeight(
          skyline.decimetres,
          skyline.side,
          (e + skyline.half) / skyline.step,
          (n + skyline.half) / skyline.step,
        ) / 10
  const wide = (e: number, n: number) => {
    const far = sky(e, n)
    if (!region) return far
    const x = e - region.east
    const y = n - region.north
    const edge = 960 - Math.max(Math.abs(x), Math.abs(y))
    if (edge <= 0) return far
    const near = surfaceHeight(region.decimetres, 241, (x + 960) / 8, (y + 960) / 8) / 10 - zero
    return near < -3000 ? far : far + (near - far) * Math.min(1, edge / 160)
  }
  return (e: number, n: number) => {
    const edge = TILE_HALF - Math.max(Math.abs(e), Math.abs(n))
    if (edge <= 0) return wide(e, n)
    const z = surfaceHeight(tile, 201, e + TILE_HALF, n + TILE_HALF) / 100
    if (z < -300) return wide(e, n)
    if (edge >= EASE) return z
    const far = wide(e, n)
    return far + ((z - far) * edge) / EASE
  }
}
